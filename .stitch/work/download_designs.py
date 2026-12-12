"""Download generated screens (HTML + screenshot) from gen-*.json results.

Each generation response carries outputComponents -> design -> screens[],
each screen has screenshot/htmlCode file entries with :download URLs.
Download endpoint returns a JSON wrapper with base64 `dataString`.
Output goes to ../designs/<KEY>.html and <KEY>.png.
"""
import os, re, json, base64, sys, socket, urllib.request

WORK = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(WORK, '..', 'designs'))
KEYHDR = open(r'D:/Software/.claude/stitch-headers.txt', encoding='utf-8').read().strip()

_orig_getaddrinfo = socket.getaddrinfo
def _patched(host, *a, **k):
    if host == 'stitch.googleapis.com':
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('64.233.189.133', 443))]
    return _orig_getaddrinfo(host, *a, **k)
socket.getaddrinfo = _patched

def fetch(url, timeout=120):
    req = urllib.request.Request(url, headers={'X-Goog-Api-Key': KEYHDR.split(':', 1)[1].strip()})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
    # JSON wrapper {"imageMetadata":..., "dataString":"<base64>"} per past experience
    try:
        obj = json.loads(raw.decode('utf-8'))
        if 'dataString' in obj:
            return base64.b64decode(obj['dataString'])
    except (ValueError, UnicodeDecodeError):
        pass
    return raw  # already binary (e.g. png)

def main():
    os.makedirs(OUT, exist_ok=True)
    pat = re.compile(r'gen-(.+)\.json$')
    ok, fail = [], []
    for fn in sorted(os.listdir(WORK)):
        m = pat.match(fn)
        if not m:
            continue
        key = m.group(1)
        d = json.load(open(os.path.join(WORK, fn), encoding='utf-8'))
        res = d.get('result') or {}
        if res.get('isError') or not res.get('content'):
            fail.append((key, 'gen result has error'))
            continue
        obj = json.loads(res['content'][0]['text'])
        screens = []
        for oc in obj.get('outputComponents', []):
            screens.extend(oc.get('design', {}).get('screens', []))
        if not screens:
            fail.append((key, 'no screens in output'))
            continue
        for i, s in enumerate(screens):
            suffix = '' if len(screens) == 1 else f'-{i}'
            try:
                html_url = (s.get('htmlCode') or {}).get('downloadUrl')
                shot_url = (s.get('screenshot') or {}).get('downloadUrl')
                if html_url:
                    data = fetch(html_url)
                    open(os.path.join(OUT, f'{key}{suffix}.html'), 'wb').write(data)
                if shot_url:
                    data = fetch(shot_url)
                    open(os.path.join(OUT, f'{key}{suffix}.png'), 'wb').write(data)
                ok.append(key)
                print(f'{key}: saved ({len(screens)} screen(s))')
            except Exception as e:  # noqa: BLE001
                fail.append((key, f'{type(e).__name__}: {e}'))
    if fail:
        print('FAILURES:')
        for k, why in fail:
            print(' ', k, '->', why)
    print(f'DONE ok={len(set(ok))} fail={len(fail)}')
    sys.exit(1 if fail else 0)

if __name__ == '__main__':
    main()
