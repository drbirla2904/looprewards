from django.db import migrations, models

import core.models


class Migration(migrations.Migration):
    dependencies = [("core", "0049_user_photos_bio")]

    operations = [
        migrations.AddField(model_name="business", name="ugc_reward_image", field=models.ImageField(blank=True, upload_to=core.models._offer_image_path)),
        migrations.AddField(model_name="coinreward", name="image", field=models.ImageField(blank=True, upload_to=core.models._offer_image_path)),
    ]
