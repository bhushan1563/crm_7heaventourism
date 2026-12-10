from fastapi import APIRouter

from ..models import SearchRequest, SearchResponse
from ..search import run_search

router = APIRouter()


@router.post("/flights/search", response_model=SearchResponse)
async def search(req: SearchRequest) -> SearchResponse:
    return await run_search(req)
