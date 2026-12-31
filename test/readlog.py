# 앱에서 보낸 로그를 읽는다: python3 -I test/readlog.py 로그.txt 새폴더  -> 시간순 요약을 찍고 사진을 새폴더에 푼다.
import sys, json, base64, pathlib
out = pathlib.Path(sys.argv[2]); out.mkdir(parents=True)
for i, l in enumerate(open(sys.argv[1], encoding='utf-8')):
    try: j = json.loads(l)
    except ValueError: print(i, '읽을 수 없는 줄'); continue
    for k in ('before', 'after', 'frame'):
        if j.get(k):
            f = out / f'{i:04d}-{k}.jpg'; f.write_bytes(base64.b64decode(j[k])); j[k] = f.name
    print(i, j.pop('t', '')[11:19], j.pop('type', '?'), json.dumps(j, ensure_ascii=False))
