from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0043_shoppost'),
    ]

    operations = [
        migrations.AddField(model_name='shoppost', name='kind',
                            field=models.CharField(choices=[('post', 'Post'), ('quick_sell', 'Quick Sell'), ('stock_release', 'Stock release')], default='post', max_length=14)),
        migrations.AddField(model_name='shoppost', name='mrp',
                            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True)),
        migrations.AddField(model_name='shoppost', name='quantity',
                            field=models.PositiveIntegerField(blank=True, null=True)),
        migrations.AddField(model_name='shoppost', name='ends_at',
                            field=models.DateTimeField(blank=True, db_index=True, null=True)),
        migrations.AddField(model_name='shoppost', name='notified',
                            field=models.BooleanField(default=False)),
    ]
