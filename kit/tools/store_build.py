"""
store_build.py <id> - what the MGU Store runs on the head unit (mgu-repo.json): the Chinese build under the app's plain
x.y.z version, as the Store takes no other. Leaves dist/<id>@<version>.tgz; the oap-sdk is put in place by the Store.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import localize

if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    localize.package_version = lambda version, language: version
    import build
    build.build(sys.argv[1], 'zh-CN')
