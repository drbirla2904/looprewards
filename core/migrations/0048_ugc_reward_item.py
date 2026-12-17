from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0047_savedoffer'),
    ]

    operations = [
        migrations.AddField(
            model_name='business',
            name='ugc_reward_item',
            field=models.CharField(blank=True, default='', max_length=60),
        ),
        migrations.AddField(
            model_name='customerpost',
            name='reward_item',
            field=models.CharField(blank=True, default='', max_length=60),
        ),
        migrations.AlterField(
            model_name='reward',
            name='trigger',
            field=models.CharField(choices=[('task', 'task'), ('welcome', 'welcome'), ('referral', 'referral'), ('retired', 'retired'), ('winback', 'winback'), ('spin', 'spin'), ('social', 'social'), ('ugc', 'ugc')], default='task', max_length=10),
        ),
    ]
