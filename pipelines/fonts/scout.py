"""Stage a Google Fonts metadata snapshot against an immutable google/fonts checkout.

The scout never upgrades an existing project's bytes. Only the local reviewed
pack is eligible for rendering. Use --activate only after reviewing the diff.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
from urllib.request import Request, urlopen
import os

def serial(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(',',':')).encode()

def sha(data):
    return hashlib.sha256(data).hexdigest()

def changes(previous, current):
    records = []
    for key in sorted(previous.keys() | current.keys()):
        old, new = previous.get(key), current.get(key)
        if old is None:
            actions = ['added']
        elif new is None:
            actions = ['removed']
        else:
            actions = [field for field in sorted(old.keys() | new.keys()) if old.get(field) != new.get(field)]
        if actions:
            records.append(dict(id=key, changes=actions))
    return records

def discover():
    key = os.environ.get('GOOGLE_FONTS_API_KEY')
    if not key:
        raise ValueError('Provide a metadata export or GOOGLE_FONTS_API_KEY')
    req = Request('https://www.googleapis.com/webfonts/v1/webfonts?capability=VF&capability=FAMILY_TAGS',
                  headers={'X-Goog-Api-Key':key})
    with urlopen(req, timeout=30) as resp:
        body = resp.read(32*1024**2 + 1)
    if len(body) > 32*1024**2:
        raise ValueError('Inventory too large')
    return json.loads(body)

def snapshot(checkout, revision, api):
    if not re.fullmatch('[a-f0-9]{40}',revision):
        raise ValueError('Expected a pinned source commit')
    def git(*args):
        return subprocess.check_output(['git','-C',str(checkout),*args])
    tree = git('ls-tree','-r',revision,'--','ofl','apache','ufl').decode().splitlines()
    folders = {}
    for entry in tree:
        fields, path = entry.split('\t',1)
        if not fields.startswith('100644 blob ') or path.count('/') != 2:
            continue
        folder, name = path.rsplit('/',1)
        if name.endswith(('.ttf','.otf')) or name in ('METADATA.pb','OFL.txt','LICENSE.txt','UFL.txt'):
            folders.setdefault(folder,{})[name] = fields.split()[-1]
    result = {}
    by_name = {}
    # Use one git process for the complete metadata inventory.
    entries = [(folder,files['METADATA.pb']) for folder,files in sorted(folders.items()) if 'METADATA.pb' in files]
    with subprocess.Popen(['git','-C',str(checkout),'cat-file','--batch'],
                          stdin=subprocess.PIPE,stdout=subprocess.PIPE) as stream:
        for folder, oid in entries:
            stream.stdin.write((oid+'\n').encode())
            stream.stdin.flush()
            size = int(stream.stdout.readline().split()[-1])
            if size > 1024**2:
                raise ValueError('Metadata too large')
            text = stream.stdout.read(size+1).decode()
            match = re.search(r'^name: "([^"]+)"',text,re.M)
            if match:
                by_name[match.group(1)] = folder
        stream.stdin.close()
    if not api.get('items'):
        raise ValueError('Refusing to publish an empty inventory')
    for item in api['items']:
        name = item['family']
        folder = by_name.get(name)
        files = folders.get(folder,{})
        fonts = {n:h for n,h in files.items() if n.endswith(('.ttf','.otf'))}
        notices = {n:h for n,h in files.items() if n.endswith('.txt')}
        key = folder or 'unresolved/'+sha(name.encode())[:20]
        result[key] = dict(family=name, metadata=files.get('METADATA.pb'),files=fonts,
            licence=notices,axes=item.get('axes',[]),tags=item.get('tags',{}),
            subsets=item.get('subsets',[]),category=item.get('category'),
            status='awaiting review' if fonts and notices else 'quarantined')
    return result

def verify(root, key):
    if not re.fullmatch('[a-f0-9]{64}',key):
        raise ValueError('Invalid manifest ID')
    data = (root/(key+'.json')).read_bytes()
    if sha(data)!=key:
        raise ValueError('Snapshot integrity failure')
    return json.loads(data)['families']

def activate(root,key):
    verify(root,key)
    tmp = root / ('.current-'+str(os.getpid()))
    tmp.write_text(key+'\n')
    tmp.replace(root/'current')

def stage(root,revision,families):
    root.mkdir(exist_ok=True,parents=True)
    pointer = root/'current'
    previous = verify(root,pointer.read_text().strip()) if pointer.exists() else {}
    data = serial(dict(revision=revision,families=families))
    key = sha(data)
    path = root/(key+'.json')
    if not path.exists():
        with path.open('xb') as f:
            f.write(data)
    verify(root,key)
    return dict(manifest=key,diff=changes(previous,families))

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,required=True)
    parser.add_argument('--checkout',type=Path)
    parser.add_argument('--revision')
    parser.add_argument('--metadata',type=Path)
    parser.add_argument('--activate')
    args=parser.parse_args()
    if args.activate:
        activate(args.root,args.activate)
    else:
        if not args.checkout or not args.revision:
            parser.error('Supply --checkout and --revision to scout')
        api=json.loads(args.metadata.read_text()) if args.metadata else discover()
        print(json.dumps(stage(args.root,args.revision,snapshot(args.checkout,args.revision,api)),indent=2))
