from fastapi import APIRouter, Depends

from ..compare import run_compare
from ..models import CompareRequest, CompareResponse
from ..ratelimit import rate_limited

router = APIRouter()


@router.post("/flights/compare", response_model=CompareResponse, dependencies=[Depends(rate_limited)])
async def compare(req: CompareRequest) -> CompareResponse:
    return await run_compare(req)
