import json, sqlite3, sys
sys.path.insert(0, 'scripts')
from romanize import romanize
db = sqlite3.connect('data/dictionary.sqlite')
preds = [[w, json.loads(f)] for w, f in db.execute(
    "SELECT word, forms FROM entries WHERE pos IN ('verb','adjective','auxiliary verb','auxiliary adjective') AND word LIKE '%다'")]
roman = [[w, p, romanize(w, p == 'noun')] for w, p in db.execute("SELECT word, pos FROM entries")]
json.dump({'predicates': preds, 'roman': roman}, open(sys.argv[1], 'w'), ensure_ascii=False)
