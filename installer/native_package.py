"""Build signed-local macOS bundles and a per-user Windows installer on macOS."""
import hashlib, os, plistlib, shutil, struct, subprocess, tempfile, zipfile
from pathlib import Path


def run(*args, **kw):
    subprocess.run(list(map(str,args)), check=True, **kw)


def compiler():
    # Big Sur command line tools can ship an SDK newer than their clang.
    sdk = Path('/Library/Developer/CommandLineTools/SDKs/MacOSX11.3.sdk')
    flags = ['-isysroot',str(sdk)] if sdk.is_dir() else []
    return ['/usr/bin/clang',*flags,'-fobjc-arc','-mmacosx-version-min=11.0','-Os','-framework','Cocoa','-framework','QuartzCore']


def icons(src,work):
    run(*compiler(),src/'Icon.m','-o',work/'icon')
    run(work/'icon',work)
    def png(n):
        return (work/f'{n}.png').read_bytes()
    def chunk(tag,data):
        return tag.encode('ascii')+struct.pack('>I',len(data)+8)+data
    parts = [(16,'icp4'),(32,'icp5'),(64,'icp6'),(128,'ic07'),(256,'ic08'),(512,'ic09'),(1024,'ic10')]
    icns=chunk('icns',b''.join(chunk(key,png(n)) for n,key in parts))
    sizes=[16,32,64,128,256]
    ico=struct.pack('<HHH',0,1,len(sizes))
    data=b''
    for n in sizes:
        ico+=struct.pack('<BBBBHHII',n%256,n%256,0,0,1,32,len(png(n)),6+16*len(sizes)+len(data))
        data+=png(n)
    return icns,ico+data


def windows(src,work,files,version,ico):
    stage=work/'win'
    stage.mkdir()
    for name in ['windows.go','manager.ps1']:
        shutil.copyfile(src/name,stage/name)
    with zipfile.ZipFile(stage/'payload.zip','x',compression=zipfile.ZIP_DEFLATED) as payload:
        for key,data in sorted(files.items()):
            payload.writestr(key,data)
        payload.writestr('RealWave.ico',ico)
    with zipfile.ZipFile(stage/'payload.zip') as z:
        assert z.testzip() is None and all(z.read(k)==v for k,v in files.items())
    out=work/f'RealWave-Setup-{version}.exe'
    env=dict(os.environ,GOOS='windows',GOARCH='amd64',CGO_ENABLED='0',GO111MODULE='off',
             GOTMPDIR=str(work),GOCACHE=str(work.parent/'go-cache'))
    run('go','build','-work','-trimpath','-buildvcs=false','-ldflags',
        '-s -w -H=windowsgui -X main.version='+version,'-o',out,'windows.go',cwd=stage,env=env)
    data=out.read_bytes()
    header=struct.unpack_from('<I',data,60)[0]
    assert data[:2]==b'MZ' and data[header:header+6]==b'PE\0\0\x64\x86'
    assert struct.unpack_from('<H',data,header+24+68)[0]==2
    assert (stage/'payload.zip').read_bytes() in data
    return out


def mac(src,work,files,version,arch,icns):
    target,edition=('x86_64','Intel') if arch=='x64' else ('arm64','Apple-Silicon')
    stage=work/arch
    app=stage/'RealWave.app'
    contents=app/'Contents'
    resources=contents/'Resources'
    binary=contents/'MacOS/RealWave'
    binary.parent.mkdir(parents=True)
    resources.mkdir()
    (stage/'Applications').symlink_to('/Applications',target_is_directory=True)
    (resources/'RealWave.icns').write_bytes(icns)
    for name,data in files.items():
        outfile=resources/'App'/name
        outfile.parent.mkdir(exist_ok=True,parents=True)
        outfile.write_bytes(data)
        outfile.chmod(0o755 if name.endswith('.command') else 0o644)
    meta=dict(CFBundleDisplayName='RealWave',CFBundleExecutable='RealWave',CFBundleName='RealWave',
        CFBundleIdentifier='com.realwave.desktop',CFBundleIconFile='RealWave',CFBundlePackageType='APPL',
        CFBundleDevelopmentRegion='en',CFBundleLocalizations=['en','pt-BR'],
        CFBundleShortVersionString=version,CFBundleVersion=version,NSHighResolutionCapable=True,
        LSMinimumSystemVersion='11.0',LSMultipleInstancesProhibited=True)
    (contents/'Info.plist').write_bytes(plistlib.dumps(meta))
    run(*compiler(),'-arch',target,src/'Manager.m','-o',binary)
    run('lipo',binary,'-verify_arch',target)
    run('codesign','--force','--sign','-','--timestamp=none',app)
    run('codesign','--verify','--strict','--deep',app)
    out=work/f'RealWave-Mac-{edition}-{version}.dmg'
    run('hdiutil','create','-quiet','-format','UDZO','-fs','HFS+','-volname','RealWave',
        '-srcfolder',stage,out)
    run('hdiutil','verify','-quiet',out)
    return out


def build(src,packages,version,dest):
    work=Path(tempfile.mkdtemp(prefix='RealWave-build-'))
    print('Build workspace:',work,flush=True)
    icns,ico=icons(src,work)
    outputs=[windows(src,work,packages['win'],version,ico)]
    for arch in ['x64','arm64']:
        outputs.append(mac(src,work,packages[arch],version,arch,icns))
    for file in outputs:
        with (dest/file.name).open('xb') as stream:
            stream.write(file.read_bytes())
        print(file.name,file.stat().st_size,hashlib.sha256(file.read_bytes()).hexdigest())
