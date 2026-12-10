from fastapi import APIRouter

from ..compare import run_compare
from ..models import CompareRequest, CompareResponse

router = APIRouter()


@router.post("/flights/compare", response_model=CompareResponse)
async def compare(req: CompareRequest) -> CompareResponse:
    return await run_compare(req)
