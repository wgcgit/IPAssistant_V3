"""Stitch API helper for IPAssistant_V3 page generation.

Works around the local DNS issue by pinning stitch.googleapis.com to a
reachable Google China GFE IPv4 (see memory: stitch-mcp-setup).
MCP endpoint is stateless: each POST carries its own JSON-RPC id.

Usage:
  python stitch_api.py call <tool> <args_json_file> <out_file>
  python stitch_api.py rest <path> <out_file>
"""
import sys, json, socket, urllib.request

IP = '64.233.189.133'   # .133 verified reachable 2026-12-12; .132 dies periodically
HOST = 'stitch.googleapis.com'

_raw = open(r'D:/Software/.claude/stitch-headers.txt', encoding='utf-8').read()
KEY = _raw.strip().split('X-Goog-Api-Key:', 1)[1].strip()

_orig_getaddrinfo = socket.getaddrinfo
def _patched(host, *a, **k):
    if host == HOST:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, '', (IP, 443))]
    return _orig_getaddrinfo(host, *a, **k)
socket.getaddrinfo = _patched

def _post(path, body, timeout):
    req = urllib.request.Request(
        f'https://{HOST}{path}', data=body, method='POST',
        headers={'X-Goog-Api-Key': KEY, 'Content-Type': 'application/json',
                 'Accept': 'application/json, text/event-stream'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode('utf-8')

def _get(path, timeout=60):
    req = urllib.request.Request(f'https://{HOST}{path}',
        headers={'X-Goog-Api-Key': KEY})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode('utf-8')

def _parse(raw):
    raw = raw.strip()
    if raw.startswith('{'):
        return json.loads(raw)
    datas = [l[5:].strip() for l in raw.splitlines() if l.startswith('data:')]
    if not datas:
        raise ValueError(f'unparseable response: {raw[:400]}')
    return json.loads(datas[-1])

def mcp_call(tool, args, timeout=580, id_=7):
    body = json.dumps({'jsonrpc': '2.0', 'id': id_, 'method': 'tools/call',
                       'params': {'name': tool, 'arguments': args}}).encode('utf-8')
    return _parse(_post('/mcp', body, timeout))

def main():
    mode = sys.argv[1]
    if mode == 'call':
        tool, args_file, out_file = sys.argv[2], sys.argv[3], sys.argv[4]
        args = json.load(open(args_file, encoding='utf-8'))
        res = mcp_call(tool, args)
        json.dump(res, open(out_file, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        err = res.get('error') or (res.get('result') or {}).get('isError')
        print(f'{tool}: {"ERROR" if err else "ok"} -> {out_file}')
        if err:
            print(json.dumps(res, ensure_ascii=False)[:2000])
    elif mode == 'rest':
        path, out_file = sys.argv[2], sys.argv[3]
        data = _get(path)
        open(out_file, 'w', encoding='utf-8').write(data)
        print(f'GET {path}: ok -> {out_file} ({len(data)} bytes)')

if __name__ == '__main__':
    main()
