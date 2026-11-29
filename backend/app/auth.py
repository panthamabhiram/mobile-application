import hashlib
import hmac
import os
import secrets
import time
from pathlib import Path
from typing import Any, Dict, Optional

import jwt
from dotenv import load_dotenv
from fastapi import Request
from jwt import PyJWKClient

ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(dotenv_path=ENV_PATH)

JWT_SECRET = os.getenv("JWT_SECRET", "verve-dev-secret-change-in-prod-2026")
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_JWT_SECRET = os.getenv("SUPABASE_JWT_SECRET", "")
JWT_ALGO = "HS256"
TOKEN_TTL_SEC = 60 * 60 * 24 * 7  # 7 days

_jwks_client: Optional[PyJWKClient] = (
    PyJWKClient(f"{SUPABASE_URL}/auth/v1/.well-known/jwks.json", cache_keys=True)
    if SUPABASE_URL
    else None
)


def hash_password(password: str, salt: Optional[str] = None) -> str:
    salt = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"{salt}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt, _ = stored.split("$", 1)
        check = hash_password(password, salt)
        return hmac.compare_digest(check, stored)
    except Exception:
        return False


def create_access_token(user_id: str, username: str, provider: str = "local") -> str:
    now = int(time.time())
    payload = {
        "sub": user_id,
        "username": username,
        "provider": provider,
        "iat": now,
        "exp": now + TOKEN_TTL_SEC,
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)


def decode_token(token: str) -> Optional[Dict[str, Any]]:
    # 1. Local FastAPI HS256 JWT
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO])
    except Exception:
        pass

    # 2. Supabase Asymmetric JWKS (ES256 / RS256)
    if _jwks_client is not None:
        try:
            signing_key = _jwks_client.get_signing_key_from_jwt(token)
            return jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256", "RS256"],
                options={"verify_aud": False},
            )
        except Exception:
            pass

    # 3. Optional Supabase Legacy HS256 JWT Secret
    if SUPABASE_JWT_SECRET:
        try:
            return jwt.decode(
                token,
                SUPABASE_JWT_SECRET,
                algorithms=[JWT_ALGO],
                options={"verify_aud": False},
            )
        except Exception:
            pass

    return None


def get_current_user_id(request: Request) -> str:
    auth_header = request.headers.get("authorization", "")
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        claims = decode_token(token)
        if claims and claims.get("sub"):
            return str(claims["sub"])
    return "guest"
