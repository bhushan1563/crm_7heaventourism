from fastapi import APIRouter, Depends

from ..models import SearchRequest, SearchResponse
from ..ratelimit import rate_limited
from ..search import run_search

router = APIRouter()


@router.post("/flights/search", response_model=SearchResponse, dependencies=[Depends(rate_limited)])
async def search(req: SearchRequest) -> SearchResponse:
    return await run_search(req)
