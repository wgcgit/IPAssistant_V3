"""Batch-generate the 21 IPAssistant_V3 screens with bounded concurrency.

Reads screens.json, takes the design system id from ds-id.txt (or --ds),
skips prompts whose result file already exists and parsed OK (safe re-run),
writes gen_<KEY>.json per screen.

Usage: python -I run_batch.py [--ds assets/...] [--workers 3] [--only P00,P01]
"""
import sys, json, os, time, threading, queue

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # allow `python -I run_batch.py`
import stitch_api

WORK = os.path.dirname(os.path.abspath(__file__))

def done_ok(path):
    if not os.path.exists(path):
        return False
    try:
        d = json.load(open(path, encoding='utf-8'))
    except Exception:
        return False
    if d.get('error'):
        return False
    res = d.get('result') or {}
    if res.get('isError'):
        return False
    return bool(res.get('content'))

def main():
    argv = sys.argv[1:]
    ds = None
    workers = 3
    only = None
    i = 0
    while i < len(argv):
        if argv[i] == '--ds':
            ds = argv[i + 1]; i += 2
        elif argv[i] == '--workers':
            workers = int(argv[i + 1]); i += 2
        elif argv[i] == '--only':
            only = argv[i + 1].split(','); i += 2
        else:
            i += 1
    if ds is None:
        ds = open(os.path.join(WORK, 'ds-id.txt'), encoding='utf-8').read().strip()
    assert ds.startswith('assets/'), f'bad design system id: {ds}'
    project_id = open(os.path.join(WORK, 'project-id.txt'), encoding='utf-8').read().strip()

    screens = json.load(open(os.path.join(WORK, 'screens.json'), encoding='utf-8'))
    keys = [k for k in screens if k != 'shell']
    if only:
        keys = [k for k in keys if k in only]

    tasks = queue.Queue()
    results = {}
    lock = threading.Lock()
    for k in keys:
        out = os.path.join(WORK, f'gen-{k}.json')
        if done_ok(out):
            with lock:
                results[k] = 'skip(already ok)'
            continue
        args_path = os.path.join(WORK, f'gen-{k}-args.json')
        json.dump({'projectId': project_id, 'prompt': screens[k]['prompt'],
                   'deviceType': 'DESKTOP', 'designSystem': ds},
                  open(args_path, 'w', encoding='utf-8'), ensure_ascii=False)
        tasks.put((k, args_path, out))

    def worker():
        while True:
            try:
                k, args_path, out = tasks.get_nowait()
            except queue.Empty:
                return
            t0 = time.time()
            try:
                res = stitch_api.mcp_call('generate_screen_from_text',
                                          json.load(open(args_path, encoding='utf-8')))
            except Exception as e:  # noqa: BLE001
                with lock:
                    results[k] = f'EXC {type(e).__name__}: {e}'
                tasks.task_done()
                continue
            json.dump(res, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
            err = res.get('error') or (res.get('result') or {}).get('isError')
            with lock:
                results[k] = ('ERROR' if err else 'ok') + f' ({time.time()-t0:.0f}s)'
            tasks.task_done()

    threads = [threading.Thread(target=worker, daemon=True) for _ in range(workers)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    for k in keys:
        print(k, '->', results.get(k, 'MISSING'))
    bad = [k for k, v in results.items() if v.startswith(('ERROR', 'EXC'))]
    print(f'DONE: {len(keys) - len(bad)}/{len(keys)} ok')
    sys.exit(1 if bad else 0)

if __name__ == '__main__':
    main()
