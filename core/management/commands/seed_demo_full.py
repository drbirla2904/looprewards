"""Full demo data set for checking every screen and feature by hand.

    python manage.py seed_demo_full            # create or refresh
    python manage.py seed_demo_full --reset    # remove the old demo set first

Everything is marked: mobile numbers start with 90000, shop names end with "(demo set)".
Logins (password for all: Demo@12345):
    owner    9000000001      staff   9000000002      vendor 9000000003
    customer 9000000011 .. 9000000015   (011 has the richest wallet)
"""
import io
from datetime import timedelta
from decimal import Decimal

from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from core.models import (
    Booking, Boost, Business, ChaiRequest, ChaiRequestInvite, ChaiMatch, CoinAccount, CoinProgram, CoinReward, CoinTransaction,
    CustomerPost, CustomerProfile, Notification, Program, PurchaseEntry, Reward, RewardGrant, ScratchCampaign, Service,
    ShopChaiSettings, ShopFollow, ShopOffer, ShopOfferItem, ShopPost, SpinSegment, SpinWheel, StaffMember, Subscription,
    Task, TaskProgress, User, Vendor,
)

PASSWORD = "Demo@12345"
TAG = " (demo set)"


def _png(color, size=(900, 900)):
    """A plain coloured picture, made without Pillow if needed, so uploads and cards have something to show."""
    try:
        from PIL import Image, ImageDraw
        img = Image.new("RGB", size, color)
        d = ImageDraw.Draw(img)
        d.ellipse((size[0] * .25, size[1] * .25, size[0] * .75, size[1] * .75), fill=(255, 255, 255))
        buf = io.BytesIO(); img.save(buf, "PNG")
        return buf.getvalue()
    except Exception:
        return b""


class Command(BaseCommand):
    help = "Create a full, clearly marked demo data set (owner, staff, vendor, customers, shops, rewards, offers, posts, chai)."

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true", help="Delete the previous demo set first.")

    def user(self, mobile, name, role="customer", **extra):
        u, _ = User.objects.get_or_create(username=mobile, defaults=dict(first_name=name, role=role, phone_verified=True, email_verified=True, **extra))
        u.first_name, u.role, u.phone_verified = name, role, True
        for k, v in extra.items():
            setattr(u, k, v)
        u.set_password(PASSWORD)
        u.save()
        return u

    @transaction.atomic
    def handle(self, *args, **opts):
        now = timezone.now()
        if opts["reset"]:
            User.objects.filter(username__startswith="90000").delete()
            self.stdout.write("Old demo set removed.")
        owner = self.user("9000000001", "Asha Demo Owner", "owner")
        staff_u = self.user("9000000002", "Ravi Counter", "staff")
        vendor_u = self.user("9000000003", "Vikram Partner", "vendor")
        Subscription.objects.update_or_create(owner=owner, defaults=dict(trial_ends=now + timedelta(days=21), paid_until=None))
        Vendor.objects.update_or_create(user=vendor_u, defaults=dict(code="DEMOV1", pan="ABCDE1234F", upi_id="vikram@upi", status="approved"))
        custs = [self.user(f"90000000{11 + i}", n, gender=g, dob=now.date().replace(year=now.year - 26 - i))
                 for i, (n, g) in enumerate([("Meera Sharma", "female"), ("Arjun Patel", "male"), ("Sana Khan", "female"), ("Rohit Verma", "male"), ("Neha Iyer", "female")])]

        shops = {}
        spec = [("cafe", "Brew & Chai", "Fresh coffee, chai and bites", "#8b5e3c", 23.2599, 77.4126), ("salon", "Glow Salon", "Hair, skin and beard care", "#b34c78", 23.2620, 77.4100),
                ("bakery_sweets", "Sweet Crumbs", "Fresh bakes every morning", "#b85c5b", 23.2570, 77.4160), ("fitness", "Motion Fitness", "Classes and personal training", "#357a91", 23.2650, 77.4200)]
        for i, (cat, name, tag, color, lat, lng) in enumerate(spec):
            b, _ = Business.objects.update_or_create(owner=owner, name=name + TAG, defaults=dict(
                category=cat, tagline=tag, brand_color=color, lat=lat, lng=lng, address="MP Nagar, Bhopal", hours="8am-10pm", phone="9000000001",
                whatsapp="9000000001", about=f"{name} is a sample shop for checking every OFFLet screen.", ugc_enabled=True, ugc_reward_coins=20,
                ugc_reward_item="Free cookie" if i == 0 else "", bookings_enabled=cat in ("salon", "fitness"), status="active", is_demo=False))
            if not b.logo:
                b.logo.save(f"demo_{b.pk}.png", ContentFile(_png(color, (400, 400))), save=True)
            if not b.banner_image:
                b.banner_image.save(f"demo_banner_{b.pk}.png", ContentFile(_png(color, (1200, 600))), save=True)
            shops[cat] = b
        StaffMember.objects.update_or_create(user=staff_u, defaults=dict(business=shops["cafe"]))

        for cat, b in shops.items():
            # stamp programme with two rewards
            prog, _ = Program.objects.get_or_create(business=b, title="Loyalty stamps", defaults=dict(active=True))
            visit, _ = Task.objects.get_or_create(program=prog, title="Every visit", defaults=dict(type="visit", target=Decimal("5")))
            spend, _ = Task.objects.get_or_create(program=prog, title="Spend Rs 1000", defaults=dict(type="amount", target=Decimal("1000")))
            r1, _ = Reward.objects.get_or_create(task=visit, title="Free item on 5th visit", defaults=dict(type="free_item", item_name="Free item", expiry_days=30))
            r2, _ = Reward.objects.get_or_create(task=spend, title="10% off next bill", defaults=dict(type="percent_off", value=10, expiry_days=45))
            Boost.objects.get_or_create(business=b, title="Tuesday double stamps", defaults=dict(multiplier=2, weekdays="1"))
            cp, _ = CoinProgram.objects.update_or_create(business=b, defaults=dict(enabled=True, spend_per_coin=10, welcome_bonus=20, visit_coins=2, referrer_bonus=25, friend_bonus=25))
            for title, cost in (("Free cookie", 40), ("Coffee on the house", 100), ("Gift hamper", 400)):
                CoinReward.objects.get_or_create(business=b, title=title, defaults=dict(cost=cost))
            ScratchCampaign.objects.get_or_create(business=b, defaults=dict(active=True, prize_title="Free sweet", prize_type="free_item"))
            wheel, _ = SpinWheel.objects.get_or_create(business=b, name="Lucky wheel", defaults=dict(active=True))
            if not wheel.segments.exists():
                for pos, (label, kind, pct) in enumerate((("5% off", "percent_off", 30), ("Free item", "free_item", 20), ("Try again", "empty", 40), ("Rs 50 off", "flat_off", 10))):
                    SpinSegment.objects.create(wheel=wheel, position=pos, label=label, reward_type=kind, probability=pct,
                                               **({"value": 5} if kind == "percent_off" else {"value": 50} if kind == "flat_off" else {}))
            ShopChaiSettings.objects.get_or_create(shop=b, defaults=dict(enabled=cat in ("cafe", "bakery_sweets"), invite_cost_coins=10))
            # offers
            if not b.offers.exists():
                o1 = ShopOffer.objects.create(business=b, offer_type="percent_off", value=20, title="Winter sale", ends_on=(now + timedelta(days=14)).date(), active=True)
                o2 = ShopOffer.objects.create(business=b, offer_type="fixed_price", value=0, title="Weekend price", ends_on=(now + timedelta(days=4)).date(), active=True)
                for off, items in ((o1, [("Signature item", 250, 0), ("Combo pack", 400, 0)]), (o2, [("Starter set", 300, 199)])):
                    for n, price, op in items:
                        it = ShopOfferItem.objects.create(offer=off, name=n, price=price, offer_price=op, description="Sample item for demo.")
                        it.image.save(f"demo_item_{it.pk}.png", ContentFile(_png("#c9a")), save=True)
            if not ShopPost.objects.filter(business=b).exists():
                p = ShopPost(business=b, text="Fresh stock just arrived. Come and see!", kind="stock_release", active=True)
                p.image.save(f"demo_post_{b.pk}.png", ContentFile(_png(b.brand_color)), save=True)
                q = ShopPost(business=b, text="Clearance: 30% off today only", kind="quick_sell", price=Decimal("140"), mrp=Decimal("200"), quantity=12, ends_at=now + timedelta(hours=30), active=True)
                q.image.save(f"demo_qs_{b.pk}.png", ContentFile(_png("#d46")), save=True)
            if b.bookings_enabled and not Service.objects.filter(business=b).exists():
                for n, mins, price in (("Haircut", 30, 300), ("Hair spa", 60, 899)):
                    Service.objects.create(business=b, name=n, duration_min=mins, price=price)

        # customers: profiles, coins, progress, history, rewards
        for ci, c in enumerate(custs):
            for si, (cat, b) in enumerate(shops.items()):
                if ci > 2 and si > 1:
                    continue
                prof, _ = CustomerProfile.objects.get_or_create(user=c, business=b)
                acct, _ = CoinAccount.objects.get_or_create(profile=prof)
                acct.balance = [250, 120, 60, 30, 15][ci] + si * 10
                acct.save()
                CoinTransaction.objects.get_or_create(account=acct, kind="bonus", reason="welcome", defaults=dict(delta=acct.balance))
                ShopFollow.objects.get_or_create(user=c, business=b)
                for k in range(3 if ci == 0 else 1):
                    PurchaseEntry.objects.create(profile=prof, task=Task.objects.filter(program__business=b).first(), value=1, status="approved",
                                                 reviewed_by=owner, reviewed_at=now - timedelta(days=k * 3 + 1), credited_value=1)
                tp, _ = TaskProgress.objects.get_or_create(profile=prof, task=Task.objects.filter(program__business=b, type="visit").first(), defaults=dict(current_value=3 if ci == 0 else 1))
                if ci == 0:
                    RewardGrant.objects.get_or_create(profile=prof, reward=Reward.objects.filter(task__program__business=b).first(), defaults=dict(expires_at=now + timedelta(days=20)))
                    if si == 0:
                        PurchaseEntry.objects.create(profile=prof, task=tp.task, value=1, status="pending")
                        PurchaseEntry.objects.create(profile=custs[1] and CustomerProfile.objects.get_or_create(user=custs[1], business=b)[0], task=tp.task, value=1, status="pending")

        # notifications for the main customer, owner and staff
        feed = [(custs[0], "You earned 50 coins at Brew & Chai.", "/app/#/shop/%s" % shops["cafe"].shop_code, False, 2), (custs[0], "New 20.00% off offer at Glow Salon: Winter sale.", "", False, 30),
                (custs[0], "Your reward 'Free item on 5th visit' at Brew & Chai expires soon.", "", True, 80), (custs[0], "Scratch card ready at Sweet Crumbs.", "", True, 400),
                (owner, "Meera Sharma sent a photo for approval.", "/app/#/ugc", False, 1), (owner, "2 purchases are waiting for approval.", "", False, 3),
                (staff_u, "A customer requested a reward redemption.", "", False, 2)]
        for u, text, link, read, hrs in feed:
            n, created = Notification.objects.get_or_create(user=u, text=text, defaults=dict(link=link, read=read))
            if created:
                Notification.objects.filter(pk=n.pk).update(created_at=now - timedelta(hours=hrs))

        # a customer post waiting for the owner (no media file: shown as an empty card, so skip when media is required)
        self.stdout.write(self.style.SUCCESS("Demo set ready."))
        self.stdout.write(__doc__)
