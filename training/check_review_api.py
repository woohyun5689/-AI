"""Validate a ready local review endpoint; no model inference requests are made."""
import json
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ORIGIN = 'http://127.0.0.1:3002'


def post(payload, path='/api/review', origin=ORIGIN):
    req = Request(ORIGIN + path, data=json.dumps(payload).encode(), headers={
        'Content-Type': 'application/json', 'Origin': origin, 'X-CodeCheck-Test': '1'})
    try:
        with urlopen(req, timeout=30) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        return error.code, json.load(error)


def main():
    with urlopen(ORIGIN + '/api/health', timeout=5) as response:
        health = json.load(response)
    assert health['task'] == 'review' and health['default_mode'] == 'base'
    assert health['review_finetuned'] is False
    assert health['phase'] == 'ready' and not health['busy'], 'Run when model is ready and idle'
    for label, payload, path, origin, expected in [
        ('source required', {}, '/api/review', ORIGIN, 400),
        ('cross-origin blocked', {'code': 'const x=1;'}, '/api/review', 'https://example.com', 403),
        ('generation endpoint removed', {}, '/api/generate', ORIGIN, 404),
        ('long input rejected without truncation', {'code': 'const x = 1;\n' * 1500}, '/api/review', ORIGIN, 400),
    ]:
        status, result = post(payload, path, origin)
        assert status == expected, (label, status, result)
        print(f'PASS {label}: HTTP {status}')
    with urlopen(ORIGIN + '/examples/task-manager.html', timeout=5) as response:
        assert response.headers['Content-Type'].startswith('text/plain')
        assert len(response.read().decode().splitlines()) == 208
    print('PASS 208-line fixture served as inert text')


if __name__ == '__main__':
    main()
