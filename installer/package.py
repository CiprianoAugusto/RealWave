"""Generate three clean, reproducible bootstrap distributions without reading local builds."""
from pathlib import Path
from io import BytesIO
import argparse, hashlib, json, re, subprocess, sys, zipfile
sys.dont_write_bytecode=True

root = Path(__file__).resolve().parents[1]
package = json.loads((root/'package.json').read_text())
version = package['version']
extension = subprocess.check_output(['node', 'spicetify/scripts/build.cjs', '--distribution'], cwd=root)
assert extension.count(b'const REALWAVE_DATA_CONNECTION=null;') == 1
assert extension.count(b'const installedQueries = {};') == 1
assert re.findall(rb'const REALWAVE_SEED=(.*?);',extension) == [b'{"audit":[],"operations":[],"localTracks":[],"_metadata":[]}']
common = {'realwave.js': extension, 'package.json': json.dumps({
    k: package[k] for k in ('name','productName','version','private')
}).encode()}
for name in ['installer/start.cjs','installer/prepare.cjs','installer/manager.cjs','lib/language.cjs','lib/genre-navigation.cjs','lib/listening-plan.cjs']:
    common[name] = (root/name).read_bytes()
# Follow only backend module references. No builds, runtime, exports or profiles.
def include(name):
    if 'backend/'+name in common:
        return
    data=(root/'backend'/name).read_bytes()
    common['backend/'+name]=data
    for child in re.findall(rb"""['"](?:\./)?([\w-]+\.cjs)['"]""",data):
        if (root/'backend'/child.decode()).is_file():
            include(child.decode())
include('server.cjs')
assert 'backend/graph-thread.cjs' in common
def guide(arch, launcher):
    name, requirement, os_name = {
        'x64': ('Mac Intel', 'Choose the Intel (x86_64) or universal installer.', 'mac'),
        'arm64': ('Mac Apple Silicon', 'Choose the Apple Silicon (arm64) or universal installer.', 'mac'),
        'win': ('Windows x64', 'Choose the direct x64 .exe installer outside the Microsoft Store.', 'windows'),
    }[arch]
    legacy = ('On macOS 11 Big Sur, keep your existing working Spotify 1.2.66.447 installation. '
              'RealWave selects Spicetify 2.40.11 for it.\n\n') if arch == 'x64' else ''
    text = f"""RealWave {version} | {name}

Getting started

1. Install Spotify Desktop, sign in and quit the app completely.
   If upgrading RealWave, restart your computer before opening the new package.
2. Extract the entire RealWave folder. Keep all files together.
3. Open "{launcher}" while online. It downloads and verifies Node.js and
   Spicetify, sets up RealWave and opens Spotify. The first sync starts automatically.
4. Use the same launcher after restarting your computer or updating Spotify.
   Switch views with {'Alt' if arch=='win' else 'Option'} + Shift + W.

RealWave uses Portuguese or English according to your language settings.

Pause AI in Settings to stop ChatGPT research and curation. Sync and local
recommendations continue. Global Radar renews on Mondays. Other recommendations
follow the interval in Settings. Choose Automatic, English or Portuguese there.
Choose your model and save your preferences. Use Reload models to retry a failed
request without changing your saved choice.

ChatGPT and web research

The mix, map, listening history and basic playlist matching work without ChatGPT.
In Settings, use Continue with ChatGPT and enable background curation for written
profiles, AI reviews and explanations. Enable web research for new Global Radar
editions, artist studies, editorial sources, researched anniversaries and checks
against custom playlist instructions. Without these options some sections may be
empty or show saved results. Relevant musical context is sent to ChatGPT when
enabled. Account limits apply. See https://github.com/CiprianoAugusto/RealWave

Spotify compatibility

{legacy}Spotify 1.3.9 is the reference for Spicetify 2.46.7 on newer systems.
Previous checks assembled the interface with Spotify 1.3.14.3042 files.
Native playback still needs validation on each platform.
Prefer an official supported Spotify build when it works.
https://www.spotify.com/download/other/

Uptodown version archive
https://spotify.en.uptodown.com/{os_name}/versions

{requirement}
Uptodown is a third-party archive. Check the version and architecture.
Older versions may lack security updates.

Restoring the original interface

Quit Spotify and run this command from the extracted folder in
{'Command Prompt' if arch=='win' else 'Terminal'}

    "{'' if arch=='win' else './'}{launcher}" --restore
"""
    return text.replace('\n','\r\n').encode('utf-8-sig') if arch=='win' else text.encode()

parser=argparse.ArgumentParser()
parser.add_argument('--zip',action='store_true',help='Produce portable archives instead of installers')
parser.add_argument('--output',type=Path,default=root/'dist')
args=parser.parse_args()
dest=args.output.resolve()
packages={}
dest.mkdir(exist_ok=True,parents=True)
for system,arch in [('Mac-Intel','x64'), ('Mac-Apple-Silicon','arm64'), ('Windows-x64','win')]:
    files=common.copy()
    if arch=='win':
        launcher='Start RealWave.cmd'
        files[launcher]=(root/launcher).read_text().replace('\n','\r\n').encode('ascii')
    else:
        launcher='Start RealWave.command'
        files[launcher]=(root/launcher).read_text().replace('target=auto','target='+arch).encode()
        subprocess.run(['zsh','-n'],input=files[launcher],check=True)
    files['README.txt']=guide(arch, launcher)
    if not args.zip:
        text=files['README.txt'].decode('utf-8-sig').replace('\r\n','\n')
        text=text[:text.index('2. Extract')]+"""2. Open the installed RealWave app. Confirm setup, then open Spotify.
3. Use the RealWave app to repair the integration after Spotify updates.
4. Switch views with """+('Alt' if arch=='win' else 'Option')+""" + Shift + W.

"""+text[text.index('RealWave uses'):text.index('Quit Spotify and run')]+'Quit Spotify and choose Restore Spotify in RealWave.\n'
        files['README.txt']=text.encode('utf-8-sig' if arch=='win' else 'utf-8')
    out=BytesIO()
    folder='RealWave-'+system
    with zipfile.ZipFile(out,'w') as z:
        for name,data in sorted(files.items()):
            if re.search(rb'/Users/|@gmail\.com|spotify:(track|playlist|artist):[a-zA-Z0-9]{22}|-----BEGIN [A-Z ]*PRIVATE KEY-----',data):
                raise ValueError('Check for personal data in '+name)
            info=zipfile.ZipInfo(folder+'/'+name)
            info.create_system=3
            info.external_attr=(0o100755 if name.endswith('.command') else 0o100644)<<16
            z.writestr(info,data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    with zipfile.ZipFile(out) as z:
        assert z.testzip() is None
        assert all(z.read(folder+'/'+key)==data for key,data in files.items())
    if not args.zip:
        packages[arch]=files
        continue
    data=out.getvalue()
    file=dest/(folder+'-'+version+'.zip')
    if not file.exists() or file.read_bytes()!=data:
        with file.open('xb') as f:
            f.write(data)
    print(file.name,len(files),len(data),hashlib.sha256(data).hexdigest())

if not args.zip:
    from native_package import build
    build(root/'installer/native',packages,version,dest)
