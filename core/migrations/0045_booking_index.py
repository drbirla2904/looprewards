from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0044_shoppost_quicksell'),
    ]

    operations = [
        migrations.AddIndex(model_name='booking',
                            index=models.Index(fields=['profile', 'status', 'starts_at'], name='booking_prof_status_start')),
    ]
