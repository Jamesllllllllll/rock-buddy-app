from pathlib import Path
import os
import shutil
import subprocess

# Build RockSniffer
def build_rocksniffer(rocksniffer_srcdir):

    # Note: RockSniffer has lots of warnings in the build
    #TODO: Eventually go through all warnings in RockSniffer and resolve them
    print('Executing dotnet build on RockSniffer...')

    try:
        build_output = subprocess.run('dotnet build /p:LangVersion=12.0 /p:Configuration=Release /p:Platform=x64', shell=True, cwd=rocksniffer_srcdir, check=True)
        print(f'RockSniffer Build Output: {build_output}')
    except Exception as e:
        print(f'Error executing dotnet build: {e}')
        raise

build_rocksniffer('./RockSniffer')

# Use the pinned internal parser unchanged for chart identity and note data.
# Skip artwork decoding in this headless process and use its silent logger.

def prepare_weekly_reader():
    source = Path('RockSniffer/RockSnifferLib/RSHelpers/PSARCUtil.cs').read_text(encoding='utf-8-sig')
    start = source.index('if (details.albumArt == null)')
    end = source.index('//Get a list of all sections', start)
    source = source[:start] + source[end:]
    # Keep the native/legacy width instead of computing display-only tuning labels.
    start = source.index("arrangementDetails.tuning =")
    end = source.index("//file hash", start)
    width = 'Program.StringCounts.Add(arrangement_id, extendedRangeStrings ?? (arrangementDetails.type == "Bass" ? 4 : 6));'
    source = source[:start] + width + '\n' + source[end:]
    source = source.replace('using RockSnifferLib.Logging;', 'using RockSnifferLib.RSHelpers;')
    source = source.replace('namespace RockSnifferLib.RSHelpers', 'namespace WeeklyReader')
    output = Path('.generated/weekly-parser/PSARCUtil.cs')
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(source, encoding='utf-8')
    subprocess.run(['dotnet', 'build', 'tooling/weekly-reader', '-c', 'Release',
                    '-p:Platform=x64', '-p:LangVersion=12.0', '-o', '.generated/weekly-reader'], check=True)

prepare_weekly_reader()
