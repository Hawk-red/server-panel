# Тесты шага locale_overlay помощника server-panel-docker (тестовый режим SP_DOCKER_TEST_ROOT, поддельный docker).
# Запуск: python3 deploy/tests/test_locale_overlay.py
import os, sys, json, hashlib, tempfile, importlib.machinery, importlib.util, unittest, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = tempfile.mkdtemp(prefix='spd-')
BASES = tempfile.mkdtemp(prefix='spd-img-')  # «образы» поддельного docker: base-<id>.json
os.environ['SP_DOCKER_TEST_ROOT'] = ROOT; shutil.copy(HERE + '/fakedocker.sh', BASES + '/docker'); os.chmod(BASES + '/docker', 0o755)
os.environ['SP_DOCKER_BIN'] = BASES + '/docker'  # помощник чистит окружение docker — «образы» лежат рядом с поддельным docker
spec = importlib.util.spec_from_loader('spd', importlib.machinery.SourceFileLoader('spd', os.path.join(HERE, '..', 'server-panel-docker')))
spd = importlib.util.module_from_spec(spec); sys.argv = ['x']; spec.loader.exec_module(spd)
class J:
    def __init__(s): s.lines = []
    def log(s, m): s.lines.append(m)
BASE_NEW = {'general': {'ok': 'OK', 'new2_8': 'Sub-path mounts'}, 'login': {'title': 'Login'}}
TR = {'_comment': 'x', 'general.ok': 'Хорошо', 'login.title': 'Вход', 'gone.key': 'Удалено'}
class T(unittest.TestCase):
    def setUp(s):
        s.d = tempfile.mkdtemp(dir=ROOT); os.chmod(s.d, 0o755)
        s.proj = s.d + '/proj'; os.mkdir(s.proj, 0o755)
        raw = json.dumps(TR, ensure_ascii=False).encode()
        open(s.proj + '/locale-ru.json', 'wb').write(raw); os.chmod(s.proj + '/locale-ru.json', 0o644)
        s.outdir = s.d + '/locales/en'; os.makedirs(s.outdir); os.chmod(s.d + '/locales', 0o755); os.chmod(s.outdir, 0o755)
        s.out = s.outdir + '/translation.json'; open(s.out, 'w').write('{"old": "x"}'); os.chmod(s.out, 0o644)
        s.ino = os.stat(s.out).st_ino
        json.dump(BASE_NEW, open(BASES + '/base-sha256:new.json', 'w'))
        s.p = {'_dir': s.proj, 'locale_overlay': {'translations': 'locale-ru.json', 'sha256': hashlib.sha256(raw).hexdigest(),
               'image_path': '/usr/share/x.json', 'out': s.out}}
    def test_build_from_new_image_in_place(s):
        j = J(); s.assertTrue(spd.locale_overlay(j, s.p, 'sha256:new'))
        d = json.load(open(s.out))
        s.assertEqual(d['general']['ok'], 'Хорошо'); s.assertEqual(d['login']['title'], 'Вход')
        s.assertEqual(d['general']['new2_8'], 'Sub-path mounts')  # новая строка — английская, не имя ключа
        s.assertEqual(os.stat(s.out).st_ino, s.ino)  # тот же inode: файл смонтирован в контейнер по inode
        s.assertIn('переведено 2 строк', j.lines[-1]); s.assertIn('gone.key', j.lines[-1])
    def test_dry_run_does_not_write(s):
        s.assertTrue(spd.locale_overlay(J(), s.p, 'sha256:new', write=False)); s.assertEqual(open(s.out).read(), '{"old": "x"}')
    def test_bad_hash_refused_file_untouched(s):
        s.p['locale_overlay']['sha256'] = '0' * 64; j = J()
        s.assertFalse(spd.locale_overlay(j, s.p, 'sha256:new')); s.assertIn('хэш', j.lines[-1]); s.assertEqual(open(s.out).read(), '{"old": "x"}')
    def test_image_read_fail_is_warning(s):
        j = J(); s.assertFalse(spd.locale_overlay(j, s.p, 'sha256:missing')); s.assertIn('ВНИМАНИЕ', j.lines[-1])
    def test_symlink_out_refused(s):
        os.remove(s.out); tgt = s.d + '/victim'; open(tgt, 'w').write('keep'); os.symlink(tgt, s.out)
        s.assertFalse(spd.locale_overlay(J(), s.p, 'sha256:new')); s.assertEqual(open(tgt).read(), 'keep')
    def test_symlink_dir_in_path_refused(s):
        real = s.d + '/real'; shutil.move(s.d + '/locales', real); os.symlink(real, s.d + '/locales')
        s.assertFalse(spd.locale_overlay(J(), s.p, 'sha256:new')); s.assertEqual(open(real + '/en/translation.json').read(), '{"old": "x"}')
    def test_writable_dir_refused(s):
        os.chmod(s.outdir, 0o777); j = J()
        s.assertFalse(spd.locale_overlay(j, s.p, 'sha256:new')); s.assertIn('каталог', j.lines[-1])
    def test_no_overlay_is_noop(s):
        s.assertTrue(spd.locale_overlay(J(), {'_dir': s.proj}, 'sha256:new'))
    def test_translations_must_be_plain_name(s):
        s.p['locale_overlay']['translations'] = '../x.json'; s.assertFalse(spd.locale_overlay(J(), s.p, 'sha256:new'))
unittest.main(verbosity=1)
