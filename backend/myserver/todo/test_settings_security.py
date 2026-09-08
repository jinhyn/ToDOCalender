import os
import subprocess
import sys
from pathlib import Path

from django.test import SimpleTestCase


PROJECT_DIR = Path(__file__).resolve().parent.parent
DEVELOPMENT_SECRET_KEY = 'dev-only-change-me-before-production'


class ProductionSettingsTests(SimpleTestCase):
    def run_check(self, *, debug, secret):
        environment = os.environ.copy()
        environment['DJANGO_DEBUG'] = 'True' if debug else 'False'
        environment['DATABASE_URL'] = 'sqlite:///:memory:'
        environment['DATABASE_SSL_REQUIRE'] = 'False'
        if secret is None:
            environment.pop('DJANGO_SECRET_KEY', None)
        else:
            environment['DJANGO_SECRET_KEY'] = secret

        return subprocess.run(
            [sys.executable, 'manage.py', 'check'],
            cwd=PROJECT_DIR,
            env=environment,
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )

    def test_production_rejects_missing_blank_and_default_secret(self):
        for secret in (None, '   ', DEVELOPMENT_SECRET_KEY):
            with self.subTest(secret=secret):
                result = self.run_check(debug=False, secret=secret)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('DJANGO_SECRET_KEY must be set', result.stderr)

    def test_production_accepts_non_default_secret(self):
        result = self.run_check(
            debug=False,
            secret='test-only-strong-secret-4f43be745f1e4c5a95476372f92750ff',
        )

        self.assertEqual(result.returncode, 0, result.stderr)

    def test_development_keeps_default_secret(self):
        result = self.run_check(debug=True, secret=None)

        self.assertEqual(result.returncode, 0, result.stderr)
