from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from rest_framework.authentication import TokenAuthentication
from rest_framework.exceptions import AuthenticationFailed


class ExpiringTokenAuthentication(TokenAuthentication):
    """Token auth with a sliding lifetime.

    A token unused for TOKEN_TTL_DAYS (default 90, 0 = never expire) stops working and the app asks the person to log in
    again. Each use pushes the expiry forward; the stored timestamp is refreshed at most once a day so busy users do not
    cause a database write per request."""

    def authenticate_credentials(self, key):
        user, token = super().authenticate_credentials(key)
        ttl_days = getattr(settings, "TOKEN_TTL_DAYS", 90)
        if ttl_days:
            now = timezone.now()
            age = now - token.created
            if age > timedelta(days=ttl_days):
                token.delete()
                raise AuthenticationFailed("Your session expired. Please log in again.")
            if age > timedelta(days=1):
                type(token).objects.filter(pk=token.pk).update(created=now)
        return user, token
