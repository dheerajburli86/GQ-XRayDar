"""Every setting is an environment variable. Secrets are SecretStr: printing or logging the settings shows ******, never a key."""
from functools import lru_cache

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore")

    upstream_url: str                      # ta-server over Railway's private network
    data_url: str                          # Supabase project that holds the market data
    data_key: SecretStr                    # its key; stays here, the browser never receives it
    app_origins: str = ""                  # comma separated; no "*"
    user_per_min: int = 2400             # the page reads about 150 pieces when it opens
    ip_per_min: int = 8000                 # a whole office can share one address
    login_per_min: int = 10                # sign-in / sign-up / password attempts from one address
    session_ttl: int = 60                  # seconds a checked login is trusted; a disabled account is out within a minute
    max_body: int = 85_000_000             # ta-server sets the tighter limit of each route
    trust_real_ip: bool = True             # x-real-ip is written by Railway's edge

    @field_validator("upstream_url", "data_url")
    @classmethod
    def _slash(cls, v: str) -> str:
        if not v.startswith(("http://", "https://")):
            raise ValueError("must be an http(s) address")
        return v.rstrip("/")

    @property
    def origins(self) -> list[str]:
        out = [o.strip().rstrip("/") for o in self.app_origins.split(",") if o.strip()]
        if "*" in out:
            raise ValueError("APP_ORIGINS may not be *")
        return out


@lru_cache
def get_settings() -> Settings:
    return Settings()
