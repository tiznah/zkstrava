"""Build an Apple silicon app and locally signed ZIP using the macOS command line tools."""
import os
import plistlib
import shutil
import struct
import subprocess
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
NAME = 'zkStrava'
IDENTIFIER = 'local.zkstrava.privatemiles'

def run(*args):
    subprocess.run(args,check=True)
def icon(iconset, destination):
    def chunk(tag, data):
        return tag.encode('ascii') + struct.pack('>I',len(data)+8) + data
    parts = []
    for size,normal,retina in [(16,'icp4','ic11'),(32,'icp5','ic12'),(128,'ic07','ic13'),(256,'ic08','ic14'),(512,'ic09','ic10')]:
        for suffix, tag in [('',normal),('@2x',retina)]:
            data=(iconset/f'icon_{size}x{size}{suffix}.png').read_bytes()
            parts.append(chunk(tag,data))
    destination.write_bytes(chunk('icns',b''.join(parts)))
def bundle(binary, stage, output):
    name = NAME
    app=stage/(name+'.app')
    contents=app/'Contents'
    exe=name.replace(' ','')
    binpath=contents/'MacOS'/exe
    resources=contents/'Resources'
    binpath.parent.mkdir(parents=True)
    resources.mkdir()
    shutil.copy(binary, binpath)
    binpath.chmod(0o755)
    if (HERE/'Resources').is_dir():
        shutil.copytree(HERE/'Resources',resources,copy_function=shutil.copy,dirs_exist_ok=True,
                        ignore=shutil.ignore_patterns('.DS_Store','._*'))
    icon(stage/'AppIcon.iconset',resources/'AppIcon.icns')
    info=dict(CFBundleIdentifier=IDENTIFIER,CFBundleName=name,CFBundleDisplayName=name,
              CFBundleExecutable=exe,CFBundleIconFile='AppIcon.icns',CFBundlePackageType='APPL',
              LSMinimumSystemVersion='14.0',NSHighResolutionCapable=True,NSPrincipalClass='NSApplication',
              CFBundleShortVersionString='0.1.0',CFBundleVersion='1',
              NSAppTransportSecurity=dict(NSAllowsArbitraryLoads=False))
    info['NSQuitAlwaysKeepsWindows']=False
    (contents/'Info.plist').write_bytes(plistlib.dumps(info))
    run('plutil','-lint',contents/'Info.plist')
    run('codesign','--force','--sign','-','--options','runtime','--timestamp=none',app)
    run('codesign','--verify','--deep','--strict','--verbose=2',app)
    output.mkdir(exist_ok=True,parents=True)
    archive=output/(name.replace(' ','-')+'-0.1.0-macOS.zip')
    with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as out:
        for item in sorted(app.rglob('*')):
            if item.is_file() and item.name!='.DS_Store': out.write(item,item.relative_to(stage))
    return archive

def main():
    with tempfile.TemporaryDirectory(prefix="mac-build-") as tmp:
        stage = Path(tmp)
        cache = Path(os.environ.get("SWIFT_CACHE",stage/"modules"))
        flags = ["swiftc", "-target", "arm64-apple-macosx14.0", "-module-cache-path", cache]
        run(*flags, HERE/"Tools/Icon.swift", "-o", stage/"icons")
        run(stage/"icons", stage)
        binary = stage/NAME.replace(" ", "")
        run(*flags, "-parse-as-library", "-O", "-whole-module-optimization",
            *sorted(HERE.glob("*.swift")), "-o", binary)
        print(bundle(binary, stage, HERE/"build"))

if __name__ == "__main__":
    main()
