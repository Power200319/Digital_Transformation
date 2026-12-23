"""Django ORM for the offline, single-request desktop worker."""
from contextlib import contextmanager
import django
from django.conf import settings

settings.configure(INSTALLED_APPS=[], DATABASES={"default": {
    "ENGINE": "django.db.backends.sqlite3",
    "NAME": ":memory:",
    "OPTIONS": {"transaction_mode": "IMMEDIATE"},
}})
django.setup()

from django.db import DatabaseError, connection, models, transaction


class Revision(models.Model):
    valid_from = models.CharField(max_length=10)
    note = models.TextField()
    data = models.JSONField()

    class Meta:
        app_label = "schedule"
        db_table = "revisions"


@contextmanager
def revisions(path):
    # Electron starts a separate process for each request.
    connection.settings_dict["NAME"] = path
    try:
        with transaction.atomic():
            # Preserve the original schema and serialize first-time creation.
            with connection.cursor() as cursor:
                cursor.execute("CREATE TABLE IF NOT EXISTS revisions "
                               "(id INTEGER PRIMARY KEY, valid_from TEXT, note TEXT, data TEXT)")
            yield Revision.objects
    finally:
        connection.close()
