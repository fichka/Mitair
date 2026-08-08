from __future__ import annotations

from fastapi import HTTPException, Request

from app.config import get_settings
from app.security import bearer_token_from_request, resolve_supabase_user


async def get_optional_user_id(request: Request) -> str | None:
    user = await resolve_supabase_user(request)
    if user is None:
        if bearer_token_from_request(request):
            raise HTTPException(status_code=401, detail="Missing or invalid Supabase token")
        return None

    user_id = user.get("id") or user.get("sub")
    if not isinstance(user_id, str) or not user_id:
        raise HTTPException(status_code=401, detail="Missing or invalid Supabase token")
    return user_id


async def get_required_user_id(request: Request) -> str | None:
    user_id = await get_optional_user_id(request)
    if user_id is None and get_settings().supabase_auth_required:
        raise HTTPException(status_code=401, detail="Sign in is required")
    return user_id
