"""Generate three clean, reproducible bootstrap distributions without reading local builds."""
from pathlib import Path
from io import BytesIO
import hashlib, json, re, subprocess, zipfile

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
for name in ['installer/start.cjs','installer/prepare.cjs','lib/genre-navigation.cjs','lib/listening-plan.cjs']:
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
    name, requirement, link = {
        'x64': ('Mac Intel', 'Use o instalador Intel (x86_64) ou universal.', 'https://spotify.br.uptodown.com/mac/versions'),
        'arm64': ('Mac Apple Silicon', 'Use o instalador Apple Silicon (arm64) ou universal.', 'https://spotify.br.uptodown.com/mac/versions'),
        'win': ('Windows x64', 'Use o instalador .exe x64 por usuário, fora da Microsoft Store.', 'https://spotify.br.uptodown.com/windows/versions'),
    }[arch]
    legacy = ('No macOS 11 Big Sur com Spotify 1.2.66.447 já funcionando, mantenha essa versão. '
              'O RealWave seleciona o Spicetify 2.40.11 para ela.\n\n') if arch == 'x64' else ''
    text = f"""RealWave {version} | {name}

Qual Spotify usar?

{legacy}O Spotify 1.3.9 é a referência de compatibilidade do Spicetify 2.46.7
nos sistemas recentes. No Spotify 1.3.14.3042, verificamos a montagem
da interface. A reprodução nativa ainda precisa de validação.
Se o RealWave já funciona, evite voltar a uma versão antiga só por esse motivo.

Spotify no Uptodown | Histórico de versões
{link}

{requirement}
O Uptodown é um arquivo de terceiros. As versões disponíveis podem mudar.
Antes de instalar, confira o número da versão e a arquitetura do arquivo.
Versões antigas podem deixar de receber correções de segurança.

Como iniciar

1. Instale o Spotify, entre na sua conta e encerre-o pelo menu Sair.
2. Extraia a pasta inteira do RealWave. Mantenha os arquivos juntos.
3. Com internet, abra "{launcher}". O comando baixa e verifica
   o Node.js e o Spicetify, prepara o RealWave e abre o Spotify.
4. Use o mesmo comando após reiniciar o computador ou atualizar o Spotify.

Para alternar entre o RealWave e o Spotify, pressione {'Alt' if arch=='win' else 'Option'} + Shift + W.
Para restaurar o Spotify, feche o aplicativo e execute na pasta extraída
{'no Prompt de Comando' if arch=='win' else 'no Terminal'}

    "{'' if arch=='win' else './'}{launcher}" --restore
"""
    return text.replace('\n','\r\n').encode('utf-8-sig') if arch=='win' else text.encode()

dest=root/'dist'
dest.mkdir(exist_ok=True)
for system,arch in [('Mac-Intel','x64'), ('Mac-Apple-Silicon','arm64'), ('Windows-x64','win')]:
    files=common.copy()
    if arch=='win':
        launcher='Iniciar RealWave.cmd'
        files[launcher]=(root/launcher).read_text().replace('\n','\r\n').encode('ascii')
    else:
        launcher='Iniciar RealWave.command'
        files[launcher]=(root/launcher).read_text().replace('target=auto','target='+arch).encode()
        subprocess.run(['zsh','-n'],input=files[launcher],check=True)
    files['README.txt']=guide(arch, launcher)
    out=BytesIO()
    folder='RealWave-'+system
    with zipfile.ZipFile(out,'w') as z:
        for name,data in sorted(files.items()):
            if re.search(rb'/Users/|@gmail\.com|spotify:(track|playlist|artist):[a-zA-Z0-9]{22}|-----BEGIN [A-Z ]*PRIVATE KEY-----',data):
                raise ValueError('Revisar dados em '+name)
            info=zipfile.ZipInfo(folder+'/'+name)
            info.create_system=3
            info.external_attr=(0o100755 if name.endswith('.command') else 0o100644)<<16
            z.writestr(info,data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    with zipfile.ZipFile(out) as z:
        assert z.testzip() is None
        assert all(z.read(folder+'/'+key)==data for key,data in files.items())
    data=out.getvalue()
    file=dest/(folder+'-'+version+'.zip')
    if not file.exists() or file.read_bytes()!=data:
        with file.open('xb') as f:
            f.write(data)
    print(file.name,len(files),len(data),hashlib.sha256(data).hexdigest())
