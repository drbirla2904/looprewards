from datetime import timedelta

from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from . import counter
from .chai import _mutual_preferences
from .models import (Business, ChaiInviteSettings, ChaiMatch, ChaiRequest, ChaiRequestInvite,
                     ChaiReport, CoinAccount, CoinTransaction, CustomerProfile, Notification, PurchaseEntry,
                     ShopChaiSettings, ShopFollow, Subscription, User)


@override_settings(CHAI_INVITE_ENABLED=True)
class ChaiInviteTests(APITestCase):
    def setUp(self):
        now = timezone.now()
        self.owner = User.objects.create_user(username="9100000001", password="password1", role="owner")
        Subscription.objects.create(owner=self.owner, trial_ends=now + timedelta(days=10))
        self.shop = Business.objects.create(owner=self.owner, name="Corner Chai", shop_code="chai01", category="cafe")
        self.config = ChaiInviteSettings.objects.create(pk=1, bonus_coins=25)

    def make_customer(self, mobile, *, gender="unspecified", match_pref="anyone", name="Customer", join_shop=True):
        user = User.objects.create_user(
            username=mobile,
            password="password1",
            first_name=name,
            role="customer",
            phone_verified=True,
            dob=timezone.localdate().replace(year=timezone.localdate().year - 25),
            gender=gender,
            match_pref=match_pref,
            last_login=timezone.now(),
        )
        profile = CustomerProfile.objects.create(user=user, business=self.shop) if join_shop else None
        return user, profile

    def request_data(self, shop_code=None):
        now = timezone.now()
        return {
            "shop_code": shop_code or self.shop.shop_code,
            "time_slot_start": (now + timedelta(minutes=5)).isoformat(),
            "time_slot_end": (now + timedelta(minutes=25)).isoformat(),
            "item": "tea",
            "pay_type": "split",
            "topic": "cricket",
            "note": "A short hello",
        }

    def fund(self, user, coins=10):
        # Creating a Chai Invite holds coins in escrow (default cost 10), so requesters need a balance.
        profile, _ = CustomerProfile.objects.get_or_create(user=user, business=self.shop)
        account, _ = CoinAccount.objects.get_or_create(profile=profile)
        account.balance += coins
        account.save(update_fields=["balance"])

    def create_request(self, user):
        self.fund(user)
        self.client.force_authenticate(user)
        response = self.client.post("/api/chai/requests/", self.request_data(), format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return ChaiRequest.objects.get(pk=response.data["id"])

    def test_only_mutually_compatible_users_are_invited(self):
        requester, _ = self.make_customer("9100000010", gender="male", match_pref="opposite")
        eligible, _ = self.make_customer("9100000011", gender="female")
        incompatible, _ = self.make_customer("9100000012", gender="male")
        chai_request = self.create_request(requester)
        invited = set(chai_request.invites.values_list("invited_user_id", flat=True))
        self.assertIn(eligible.id, invited)
        self.assertNotIn(incompatible.id, invited)
        self.assertTrue(_mutual_preferences(requester, eligible))

    def test_profile_created_request_joins_shop_notifies_shop_and_reports_reward(self):
        requester, _ = self.make_customer("9100000015", join_shop=False)
        self.make_customer("9100000016")
        # A customer with no shop profile has no coins there, so use a free invite to test the join flow.
        ShopChaiSettings.objects.create(shop=self.shop, invite_cost_coins=0, approval_mode="auto", bonus_coins=25)
        self.client.force_authenticate(requester)
        response = self.client.post("/api/chai/requests/", self.request_data(), format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(CustomerProfile.objects.filter(user=requester, business=self.shop, status="active").exists())
        self.assertEqual(response.data["bonus_coins"], 0)
        self.assertEqual(response.data["invites_sent"], 1)
        self.assertTrue(Notification.objects.filter(user=self.owner, text__contains="Chai Invite request from Customer").exists())
        self.assertTrue(Notification.objects.filter(user=self.owner, text__contains="Chai Invite request from Customer",
                                                    link="/app/#/chai").exists())

    def test_shop_inbox_lists_its_requests_and_rejects_other_shops(self):
        requester, _ = self.make_customer("9100000027")
        chai_request = self.create_request(requester)

        self.client.force_authenticate(self.owner)
        response = self.client.get(f"/api/b/{self.shop.shop_code}/chai/requests/")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["id"], chai_request.id)
        self.assertEqual(response.data[0]["customer"], "Customer")
        self.assertEqual(response.data[0]["invites_sent"], 0)

        other_owner = User.objects.create_user(username="9100000028", password="password1", role="owner")
        other_shop = Business.objects.create(owner=other_owner, name="Other shop", shop_code="other1")
        forbidden = self.client.get(f"/api/b/{other_shop.shop_code}/chai/requests/")
        self.assertEqual(forbidden.status_code, 403)

    def test_nearby_partner_shop_customer_is_invited_and_joins_only_after_accepting(self):
        self.shop.lat, self.shop.lng = 23.2000, 77.4000
        self.shop.save(update_fields=["lat", "lng"])
        nearby_shop = Business.objects.create(
            owner=self.owner, name="Nearby Store", shop_code="near01", lat=23.2150, lng=77.4100
        )
        distant_shop = Business.objects.create(
            owner=self.owner, name="Distant Store", shop_code="far001", lat=23.3000, lng=77.5000
        )
        requester, _ = self.make_customer("9100000017")
        nearby, _ = self.make_customer("9100000018", join_shop=False)
        distant, _ = self.make_customer("9100000019", join_shop=False)
        CustomerProfile.objects.create(user=nearby, business=nearby_shop)
        CustomerProfile.objects.create(user=distant, business=distant_shop)
        chai_request = self.create_request(requester)

        invitees = set(chai_request.invites.values_list("invited_user_id", flat=True))
        self.assertIn(nearby.id, invitees)
        self.assertNotIn(distant.id, invitees)
        self.assertFalse(CustomerProfile.objects.filter(user=nearby, business=self.shop).exists())

        self.client.force_authenticate(nearby)
        response = self.client.post(f"/api/chai/requests/{chai_request.id}/accept/", {}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(CustomerProfile.objects.filter(user=nearby, business=self.shop, status="active").exists())

    def test_customer_without_any_shop_profile_can_accept(self):
        requester, _ = self.make_customer("9100000025")
        unlinked, _ = self.make_customer("9100000026", join_shop=False)
        chai_request = self.create_request(requester)
        self.assertIn(unlinked.id, chai_request.invites.values_list("invited_user_id", flat=True))

        self.client.force_authenticate(unlinked)
        response = self.client.post(f"/api/chai/requests/{chai_request.id}/accept/", {}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(CustomerProfile.objects.filter(user=unlinked, business=self.shop, status="active").exists())

    def test_shop_discovery_includes_reward_for_central_request_form(self):
        response = self.client.get("/api/shops/discover/")
        self.assertEqual(response.status_code, 200)
        shop = next(row for row in response.data["shops"] if row["shop_code"] == self.shop.shop_code)
        self.assertTrue(shop["chai_enabled"])
        self.assertEqual(shop["chai_bonus_coins"], 0)

    def test_widening_overrides_requester_but_not_invitee_preference(self):
        requester, _ = self.make_customer("9100000020", gender="female", match_pref="women_only")
        same_gender_required, _ = self.make_customer("9100000021", gender="male", match_pref="same")
        anyone, _ = self.make_customer("9100000022", gender="male")
        self.assertFalse(_mutual_preferences(requester, same_gender_required, widened=True))
        self.assertTrue(_mutual_preferences(requester, anyone, widened=True))

    def test_only_one_invited_user_can_accept(self):
        requester, _ = self.make_customer("9100000030")
        first, _ = self.make_customer("9100000031")
        second, _ = self.make_customer("9100000032")
        chai_request = self.create_request(requester)
        self.assertEqual(chai_request.invites.count(), 2)

        self.client.force_authenticate(first)
        winner = self.client.post(f"/api/chai/requests/{chai_request.id}/accept/", {}, format="json")
        self.assertEqual(winner.status_code, 201, winner.data)

        self.client.force_authenticate(second)
        late = self.client.post(f"/api/chai/requests/{chai_request.id}/accept/", {}, format="json")
        self.assertEqual(late.status_code, 409)
        self.assertEqual(ChaiMatch.objects.filter(request=chai_request).count(), 1)

    def test_daily_request_and_accept_limits(self):
        self.config.daily_request_limit = 1
        self.config.daily_accept_limit = 1
        self.config.save()
        requester, _ = self.make_customer("9100000040")
        accepter, _ = self.make_customer("9100000041")
        other_requester, _ = self.make_customer("9100000042")
        first_request = self.create_request(requester)
        self.client.force_authenticate(requester)
        capped = self.client.post("/api/chai/requests/", self.request_data(), format="json")
        self.assertEqual(capped.status_code, 400)

        other_request = self.create_request(other_requester)
        self.client.force_authenticate(accepter)
        accepted = self.client.post(f"/api/chai/requests/{first_request.id}/accept/", {}, format="json")
        self.assertEqual(accepted.status_code, 201, accepted.data)
        capped_accept = self.client.post(f"/api/chai/requests/{other_request.id}/accept/", {}, format="json")
        self.assertEqual(capped_accept.status_code, 400)

    def test_both_shop_scans_credit_ledger_and_record_visits(self):
        requester, requester_profile = self.make_customer("9100000050")
        accepter, accepter_profile = self.make_customer("9100000051")
        now = timezone.now()
        chai_request = ChaiRequest.objects.create(
            requester=requester,
            shop=self.shop,
            time_slot_start=now - timedelta(minutes=1),
            time_slot_end=now + timedelta(minutes=20),
            expires_at=now + timedelta(minutes=20),
            item="tea",
            pay_type="split",
            topic="study",
            status="matched",
        )
        match = ChaiMatch.objects.create(request=chai_request, accepter=accepter)
        code = counter.current(self.shop)[0]

        self.client.force_authenticate(requester)
        first = self.client.post(f"/api/chai/matches/{match.id}/scan/", {"counter_code": code}, format="json")
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(first.data["status"], "active")

        self.client.force_authenticate(accepter)
        second = self.client.post(f"/api/chai/matches/{match.id}/scan/", {"counter_code": code}, format="json")
        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(second.data["status"], "completed")
        # a meet-up never pays shop coins or stamps
        self.assertFalse(CoinTransaction.objects.filter(reason="chai").exists())
        self.assertFalse(PurchaseEntry.objects.filter(profile__in=(requester_profile, accepter_profile)).exists())

    def test_chat_is_private_and_limits_message_length(self):
        requester, _ = self.make_customer("9100000060")
        accepter, _ = self.make_customer("9100000061")
        outsider, _ = self.make_customer("9100000062")
        chai_request = ChaiRequest.objects.create(
            requester=requester,
            shop=self.shop,
            time_slot_start=timezone.now(),
            time_slot_end=timezone.now() + timedelta(minutes=20),
            expires_at=timezone.now() + timedelta(minutes=20),
            item="coffee",
            pay_type="treat",
            topic="music",
            status="matched",
        )
        match = ChaiMatch.objects.create(request=chai_request, accepter=accepter)
        self.client.force_authenticate(outsider)
        hidden = self.client.get(f"/api/chai/matches/{match.id}/messages/")
        self.assertEqual(hidden.status_code, 404)

        self.client.force_authenticate(requester)
        too_long = self.client.post(f"/api/chai/matches/{match.id}/messages/", {"body": "x" * 201}, format="json")
        self.assertEqual(too_long.status_code, 400)
        safe = self.client.post(f"/api/chai/matches/{match.id}/messages/", {"body": "<b>On my way</b>"}, format="json")
        self.assertEqual(safe.status_code, 201)
        self.assertEqual(safe.data["body"], "On my way")

    def test_three_reports_suspend_access(self):
        reported, _ = self.make_customer("9100000070")
        for number in range(3):
            reporter, _ = self.make_customer(f"910000007{number + 1}")
            now = timezone.now()
            chai_request = ChaiRequest.objects.create(
                requester=reporter,
                shop=self.shop,
                time_slot_start=now,
                time_slot_end=now + timedelta(minutes=20),
                expires_at=now + timedelta(minutes=20),
                item="tea",
                pay_type="split",
                topic="cricket",
                status="matched",
            )
            match = ChaiMatch.objects.create(request=chai_request, accepter=reported)
            self.client.force_authenticate(reporter)
            response = self.client.post(f"/api/chai/matches/{match.id}/report/", {"reason": "Inappropriate behavior"}, format="json")
            self.assertEqual(response.status_code, 201)
        reported.refresh_from_db()
        self.assertTrue(reported.chai_suspended)
        self.assertEqual(ChaiReport.objects.filter(reported_user=reported).count(), 3)

    def test_admin_stats_page_renders(self):
        admin = User.objects.create_superuser(username="9100000080", password="password1")
        self.client.force_authenticate(user=None)
        self.client.force_login(admin)
        response = self.client.get("/admin/core/chaiinvitesettings/stats/")
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Chai Invite stats")

    @override_settings(DEBUG=True, NOTIFY_WEBHOOK_URL="")
    def test_phone_verification_returns_local_code_and_verifies(self):
        user, _ = self.make_customer("9100000090")
        user.phone_verified = False
        user.save(update_fields=["phone_verified"])
        self.client.force_authenticate(user)
        sent = self.client.post("/api/chai/phone/otp/", {}, format="json")
        self.assertEqual(sent.status_code, 200, sent.data)
        self.assertRegex(sent.data["dev_otp"], r"^\d{6}$")
        verified = self.client.post("/api/chai/phone/verify/", {"otp": sent.data["dev_otp"]}, format="json")
        self.assertEqual(verified.status_code, 200, verified.data)
        user.refresh_from_db()
        self.assertTrue(user.phone_verified)

    def _complete_meetup(self, requester, accepter):
        now = timezone.now()
        chai_request = ChaiRequest.objects.create(
            requester=requester, shop=self.shop, time_slot_start=now - timedelta(minutes=1),
            time_slot_end=now + timedelta(minutes=20), expires_at=now + timedelta(minutes=20),
            item="tea", pay_type="split", topic="study", status="matched")
        match = ChaiMatch.objects.create(request=chai_request, accepter=accepter)
        code = counter.current(self.shop)[0]
        for user in (requester, accepter):
            self.client.force_authenticate(user)
            self.client.post(f"/api/chai/matches/{match.id}/scan/", {"counter_code": code}, format="json")
        return match

    def test_completed_meetup_follows_the_shop_and_tells_the_shop(self):
        requester, _ = self.make_customer("9100000070")
        accepter, _ = self.make_customer("9100000071")
        self._complete_meetup(requester, accepter)
        self.assertTrue(ShopFollow.objects.filter(user=requester, business=self.shop).exists())
        self.assertTrue(ShopFollow.objects.filter(user=accepter, business=self.shop).exists())
        self.assertTrue(Notification.objects.filter(user=self.owner, text__contains="Chai meet-up completed").exists())

    def test_customer_chai_journey_and_badge(self):
        requester, _ = self.make_customer("9100000072")
        accepter, _ = self.make_customer("9100000073")
        self._complete_meetup(requester, accepter)
        self.client.force_authenticate(requester)
        stats = self.client.get("/api/chai/stats/").data
        self.assertEqual((stats["meetups"], stats["shops"], stats["meetups_30d"]), (1, 1, 1))
        self.assertEqual((stats["badge"], stats["next_badge"], stats["meetups_to_next"]), ("Chai Starter", "Chai Regular", 2))

    def test_shop_chai_stats_and_access(self):
        requester, _ = self.make_customer("9100000074")
        accepter, _ = self.make_customer("9100000075")
        self._complete_meetup(requester, accepter)
        self.client.force_authenticate(self.owner)
        stats = self.client.get(f"/api/b/{self.shop.shop_code}/chai/stats/")
        self.assertEqual(stats.status_code, 200, stats.data)
        self.assertEqual((stats.data["meetups_30d"], stats.data["people_30d"]), (1, 2))
        self.assertEqual(stats.data["new_customers_30d"], 2)
        self.assertEqual(stats.data["followers_from_chai"], 2)
        self.assertEqual(len(stats.data["busy_hours"]), 1)
        self.client.force_authenticate(requester)
        self.assertEqual(self.client.get(f"/api/b/{self.shop.shop_code}/chai/stats/").status_code, 403)

    def test_shop_page_shows_recent_meetup_count(self):
        requester, _ = self.make_customer("9100000076")
        accepter, _ = self.make_customer("9100000077")
        self._complete_meetup(requester, accepter)
        self.assertEqual(self.client.get(f"/api/b/{self.shop.shop_code}/").data["chai_meetups_30d"], 1)


    def test_only_cafes_and_restaurants_can_host_chai(self):
        requester, _ = self.make_customer("9100000080")
        for category, allowed in (("cafe", True), ("restaurant", True), ("salon", False), ("grocery", False)):
            self.shop.category = category
            self.shop.save(update_fields=["category"])
            ChaiRequest.objects.filter(requester=requester).delete()
            self.client.force_authenticate(requester)
            response = self.client.post("/api/chai/requests/", self.request_data(), format="json")
            self.assertEqual(response.status_code, 201 if allowed else 400, (category, response.data))
        self.shop.category = "salon"
        self.shop.save(update_fields=["category"])
        self.assertFalse(self.client.get(f"/api/b/{self.shop.shop_code}/").data["chai_enabled"])

    def test_requests_are_accepted_automatically_and_shops_give_no_bonus(self):
        # a shop row still set to "owner approval" or with a bonus behaves as automatic with no bonus; the first invite is free
        ShopChaiSettings.objects.create(shop=self.shop, approval_mode="owner", bonus_coins=50, invite_cost_coins=30)
        requester, _ = self.make_customer("9100000081")
        self.make_customer("9100000082")
        self.client.force_authenticate(requester)
        response = self.client.post("/api/chai/requests/", self.request_data(), format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual((response.data["owner_approved"] if "owner_approved" in response.data else True, response.data["coin_cost"], response.data["bonus_coins"]), (True, 0, 0))
        self.assertEqual(response.data["invites_sent"], 1)
        self.client.force_authenticate(self.owner)
        saved = self.client.patch(f"/api/b/{self.shop.shop_code}/chai/settings/", {"bonus_coins": 100, "approval_mode": "owner"}, format="json")
        self.assertEqual((saved.data["bonus_coins"], saved.data["invite_cost_coins"], saved.data["approval_mode"]), (0, 30, "auto"))


    def _balance(self, user):
        return CoinAccount.objects.get(profile=CustomerProfile.objects.get(user=user, business=self.shop)).balance

    def test_first_invite_is_free_then_inviter_pays_the_shop(self):
        requester, _ = self.make_customer("9100000090")
        accepter, _ = self.make_customer("9100000091")
        self.client.force_authenticate(requester)
        first = self.client.post("/api/chai/requests/", self.request_data(), format="json")
        self.assertEqual((first.status_code, first.data["coin_cost"]), (201, 0))   # no coins needed at all
        ChaiRequest.objects.filter(pk=first.data["id"]).delete()
        self._complete_meetup(requester, accepter)
        self.fund(requester, 25)
        self.client.force_authenticate(requester)
        second = self.client.post("/api/chai/requests/", self.request_data(), format="json")
        self.assertEqual((second.status_code, second.data["coin_cost"]), (201, 10), second.data)
        self.assertEqual(self._balance(requester), 15)          # held at once

    def test_later_invite_needs_enough_coins_and_refunds_if_cancelled(self):
        requester, _ = self.make_customer("9100000092")
        accepter, _ = self.make_customer("9100000093")
        self._complete_meetup(requester, accepter)
        self.client.force_authenticate(requester)
        poor = self.client.post("/api/chai/requests/", self.request_data(), format="json")
        self.assertEqual(poor.status_code, 400)                  # no coins at this shop yet
        self.fund(requester, 10)
        ok = self.client.post("/api/chai/requests/", self.request_data(), format="json")
        self.assertEqual(ok.status_code, 201, ok.data)
        self.assertEqual(self._balance(requester), 0)
        self.client.post(f"/api/chai/requests/{ok.data['id']}/cancel/", {}, format="json")
        self.assertEqual(self._balance(requester), 10)          # nobody accepted: refunded

    def test_coins_stay_with_the_shop_after_the_meetup(self):
        requester, _ = self.make_customer("9100000094")
        accepter, _ = self.make_customer("9100000095")
        self._complete_meetup(requester, accepter)
        self.fund(requester, 10)
        self.client.force_authenticate(requester)
        request_id = self.client.post("/api/chai/requests/", self.request_data(), format="json").data["id"]
        chai_request = ChaiRequest.objects.get(pk=request_id)
        now = timezone.now()
        chai_request.time_slot_start = now - timedelta(minutes=1)
        chai_request.status = "matched"
        chai_request.save(update_fields=["time_slot_start", "status"])
        match = ChaiMatch.objects.create(request=chai_request, accepter=accepter)
        code = counter.current(self.shop)[0]
        for user in (requester, accepter):
            self.client.force_authenticate(user)
            self.client.post(f"/api/chai/matches/{match.id}/scan/", {"counter_code": code}, format="json")
        self.assertEqual(self._balance(requester), 0)           # not refunded: the shop kept it
        self.client.force_authenticate(self.owner)
        stats = self.client.get(f"/api/b/{self.shop.shop_code}/chai/stats/").data
        self.assertEqual(stats["coins_received_30d"], 10)

    def test_invitee_sees_limited_profile_before_accepting(self):
        requester, _ = self.make_customer("9100000030", name="Aarav Shah")
        invitee, _ = self.make_customer("9100000031")
        requester.bio = "Filter coffee fan"
        requester.save(update_fields=["bio"])
        self.create_request(requester)
        self.client.force_authenticate(invitee)
        rows = self.client.get("/api/chai/invites/").data
        who = rows[0]["from"]
        self.assertEqual(who["name"], "Aarav")
        self.assertEqual(who["bio"], "Filter coffee fan")
        self.assertEqual(who["age"], 25)
        for secret in ("mobile", "username", "dob", "gender", "match_pref", "phone"):
            self.assertNotIn(secret, who)
        detail = self.client.get(f"/api/chai/requests/{rows[0]['request']['id']}/").data
        self.assertEqual(detail["from"]["name"], "Aarav")
