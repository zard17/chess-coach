# 로그 서버에서 읽는다: python3 -I test/livelog.py 코드파일 새폴더 [최근 몇 묶음, 기본 60]
# 받은 줄을 새폴더/log.txt 로 저장하니, 이어서 readlog.py 로 본다.
import sys, json, urllib.request, urllib.parse, pathlib
B = 'https://firestore.googleapis.com/v1/projects/daramjwi-maeul-e8d53/databases/(default)/documents/chessLogs/'
code, out, n = open(sys.argv[1]).read().strip(), pathlib.Path(sys.argv[2]), sys.argv[3] if len(sys.argv) > 3 else '60'
q = urllib.parse.urlencode({'pageSize': n, 'orderBy': 'at desc'})
docs = json.load(urllib.request.urlopen(f'{B}{code}/batches?{q}', timeout=20)).get('documents', [])
out.mkdir(parents=True)
(out / 'log.txt').write_text('\n'.join(d['fields']['lines']['stringValue'] for d in reversed(docs)), encoding='utf-8')
print(len(docs), '묶음')
