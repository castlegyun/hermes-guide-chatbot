질문 134개 (생성 131 + 실제 3), 질의 임베딩 파일 model_quantized

| 문서 임베딩 | 질문 | 검색 | Hit@1 | Hit@5 | Hit@10 | MRR@10 |
|---|---|---|---|---|---|---|
| sentence-title | ko | vector | 61.9 | 77.6 | 84.3 | 0.693 |
| sentence-title | ko | bm25 | 17.2 | 29.9 | 37.3 | 0.232 |
| sentence-title | ko | append | 61.9 | 77.6 | 84.3 | 0.693 |
| sentence-title | ko | rrf | 50.7 | 70.9 | 79.1 | 0.592 |
| sentence-title | en | vector | 69.4 | 86.6 | 90.3 | 0.766 |
| sentence-title | en | bm25 | 67.9 | 82.8 | 91.8 | 0.748 |
| sentence-title | en | append | 69.4 | 86.6 | 90.3 | 0.766 |
| sentence-title | en | rrf | 70.1 | 90.3 | 98.5 | 0.787 |
| sentence-title | ko→en | vector | 48.5 | 67.9 | 74.6 | 0.574 |
| sentence-title | ko→en | bm25 | 44.8 | 70.9 | 77.6 | 0.561 |
| sentence-title | ko→en | append | 48.5 | 67.9 | 74.6 | 0.574 |
| sentence-title | ko→en | rrf | 51.5 | 75.4 | 82.1 | 0.611 |
| sentence-title | ko 벡터 + 번역 BM25 | rrf (BM25×1) | 60.4 | 82.1 | 89.6 | 0.701 |
| sentence-title | ko 벡터 + 번역 BM25 | rrf (BM25×0.5) | 61.2 | 85.8 | 90.3 | 0.708 |
