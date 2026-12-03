질문 134개 (생성 131 + 실제 3), 질의 임베딩 파일 model_no_gather_q4

| 문서 임베딩 | 질문 | 검색 | Hit@1 | Hit@5 | Hit@10 | MRR@10 |
|---|---|---|---|---|---|---|
| sentence-title | ko | vector | 58.2 | 77.6 | 83.6 | 0.676 |
| sentence-title | ko | bm25 | 17.2 | 29.9 | 37.3 | 0.232 |
| sentence-title | ko | append | 58.2 | 77.6 | 83.6 | 0.676 |
| sentence-title | ko | rrf | 46.3 | 70.9 | 80.6 | 0.566 |
| sentence-title | en | vector | 68.7 | 87.3 | 89.6 | 0.762 |
| sentence-title | en | bm25 | 67.9 | 82.8 | 91.8 | 0.748 |
| sentence-title | en | append | 68.7 | 87.3 | 89.6 | 0.762 |
| sentence-title | en | rrf | 70.1 | 89.6 | 98.5 | 0.785 |
| sentence-title | ko→en | vector | 44.8 | 67.9 | 73.1 | 0.550 |
| sentence-title | ko→en | bm25 | 44.8 | 70.9 | 77.6 | 0.561 |
| sentence-title | ko→en | append | 44.8 | 67.9 | 73.1 | 0.550 |
| sentence-title | ko→en | rrf | 48.5 | 74.6 | 82.1 | 0.597 |
| sentence-title | ko 벡터 + 번역 BM25 | rrf (BM25×1) | 56.7 | 83.6 | 89.6 | 0.682 |
| sentence-title | ko 벡터 + 번역 BM25 | rrf (BM25×0.5) | 60.4 | 85.1 | 90.3 | 0.703 |
