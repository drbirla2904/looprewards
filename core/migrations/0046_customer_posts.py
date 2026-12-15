import django.db.models.deletion
import django.utils.timezone
from django.conf import settings
from django.db import migrations, models

import core.models


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ('core', '0045_booking_index'),
    ]

    operations = [
        migrations.AddField(model_name='business', name='ugc_enabled', field=models.BooleanField(default=False)),
        migrations.AddField(model_name='business', name='ugc_reward_coins', field=models.PositiveIntegerField(default=20)),
        migrations.CreateModel(
            name='CustomerPost',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('kind', models.CharField(choices=[('photo', 'Photo'), ('reel', 'Reel')], max_length=6)),
                ('media', models.FileField(blank=True, upload_to=core.models._ugc_media_path)),
                ('poster', models.ImageField(blank=True, upload_to=core.models._ugc_media_path)),
                ('caption', models.CharField(blank=True, max_length=300)),
                ('duration', models.FloatField(default=0)),
                ('status', models.CharField(choices=[('processing', 'Processing'), ('pending', 'Waiting for the shop'), ('approved', 'Approved'), ('rejected', 'Declined'), ('withdrawn', 'Withdrawn'), ('failed', 'Could not be processed')], default='processing', max_length=10)),
                ('error', models.CharField(blank=True, max_length=200)),
                ('consent', models.BooleanField(default=False)),
                ('owner_note', models.CharField(blank=True, max_length=200)),
                ('reward_coins', models.PositiveIntegerField(default=0)),
                ('rewarded', models.BooleanField(default=False)),
                ('ig_state', models.CharField(blank=True, choices=[('', 'Not posted'), ('publishing', 'Posting'), ('published', 'Posted'), ('failed', 'Failed')], default='', max_length=10)),
                ('ig_media_id', models.CharField(blank=True, max_length=40)),
                ('ig_permalink', models.CharField(blank=True, max_length=200)),
                ('ig_error', models.CharField(blank=True, max_length=300)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('decided_at', models.DateTimeField(blank=True, null=True)),
                ('author', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='ugc_posts', to=settings.AUTH_USER_MODEL)),
                ('business', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='ugc_posts', to='core.business')),
            ],
            options={'ordering': ('-created_at', '-id')},
        ),
        migrations.CreateModel(
            name='InstagramConnection',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('ig_user_id', models.CharField(max_length=40)),
                ('username', models.CharField(blank=True, max_length=60)),
                ('token_enc', models.TextField()),
                ('expires_at', models.DateTimeField()),
                ('refreshed_at', models.DateTimeField(default=django.utils.timezone.now)),
                ('connected_at', models.DateTimeField(auto_now_add=True)),
                ('business', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name='instagram', to='core.business')),
            ],
        ),
        migrations.AddIndex(model_name='customerpost', index=models.Index(fields=['business', 'status', '-id'], name='ugc_biz_status_id')),
        migrations.AddIndex(model_name='customerpost', index=models.Index(fields=['author', '-id'], name='ugc_author_id')),
    ]
