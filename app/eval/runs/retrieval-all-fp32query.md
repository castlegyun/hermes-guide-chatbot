질문 134개 (생성 131 + 실제 3), 질의 임베딩 파일 model

| 문서 임베딩 | 질문 | 검색 | Hit@1 | Hit@5 | Hit@10 | MRR@10 |
|---|---|---|---|---|---|---|
| mean-plain | ko | vector | 50.0 | 69.4 | 78.4 | 0.592 |
| mean-plain | ko | bm25 | 17.2 | 29.9 | 37.3 | 0.232 |
| mean-plain | ko | append | 50.0 | 69.4 | 78.4 | 0.592 |
| mean-plain | ko | rrf | 39.6 | 66.4 | 76.1 | 0.512 |
| mean-plain | en | vector | 57.5 | 80.6 | 87.3 | 0.667 |
| mean-plain | en | bm25 | 67.9 | 82.8 | 91.8 | 0.748 |
| mean-plain | en | append | 57.5 | 80.6 | 87.3 | 0.667 |
| mean-plain | en | rrf | 70.9 | 91.0 | 94.0 | 0.793 |
| mean-plain | ko→en | vector | 36.6 | 63.4 | 70.1 | 0.468 |
| mean-plain | ko→en | bm25 | 44.8 | 70.9 | 77.6 | 0.561 |
| mean-plain | ko→en | append | 36.6 | 63.4 | 70.1 | 0.468 |
| mean-plain | ko→en | rrf | 47.8 | 74.6 | 85.1 | 0.612 |
| mean-plain | ko 벡터 + 번역 BM25 | rrf (BM25×1) | 56.0 | 82.1 | 88.1 | 0.675 |
| mean-plain | ko 벡터 + 번역 BM25 | rrf (BM25×0.5) | 53.7 | 82.8 | 86.6 | 0.661 |
| mean-title | ko | vector | 59.7 | 81.3 | 88.1 | 0.688 |
| mean-title | ko | bm25 | 17.2 | 29.9 | 37.3 | 0.232 |
| mean-title | ko | append | 59.7 | 81.3 | 88.1 | 0.688 |
| mean-title | ko | rrf | 47.0 | 73.1 | 82.8 | 0.572 |
| mean-title | en | vector | 69.4 | 89.6 | 91.0 | 0.769 |
| mean-title | en | bm25 | 67.9 | 82.8 | 91.8 | 0.748 |
| mean-title | en | append | 69.4 | 89.6 | 91.0 | 0.769 |
| mean-title | en | rrf | 71.6 | 91.0 | 97.0 | 0.798 |
| mean-title | ko→en | vector | 47.8 | 68.7 | 73.1 | 0.567 |
| mean-title | ko→en | bm25 | 44.8 | 70.9 | 77.6 | 0.561 |
| mean-title | ko→en | append | 47.8 | 68.7 | 73.1 | 0.567 |
| mean-title | ko→en | rrf | 52.2 | 76.9 | 82.8 | 0.622 |
| mean-title | ko 벡터 + 번역 BM25 | rrf (BM25×1) | 59.7 | 82.8 | 88.8 | 0.696 |
| mean-title | ko 벡터 + 번역 BM25 | rrf (BM25×0.5) | 61.9 | 85.1 | 89.6 | 0.714 |
| sentence-plain | ko | vector | 53.7 | 73.9 | 82.1 | 0.626 |
| sentence-plain | ko | bm25 | 17.2 | 29.9 | 37.3 | 0.232 |
| sentence-plain | ko | append | 53.7 | 73.9 | 82.1 | 0.626 |
| sentence-plain | ko | rrf | 41.8 | 70.9 | 79.1 | 0.533 |
| sentence-plain | en | vector | 61.9 | 83.6 | 88.8 | 0.717 |
| sentence-plain | en | bm25 | 67.9 | 82.8 | 91.8 | 0.748 |
| sentence-plain | en | append | 61.9 | 83.6 | 88.8 | 0.717 |
| sentence-plain | en | rrf | 68.7 | 92.5 | 96.3 | 0.791 |
| sentence-plain | ko→en | vector | 39.6 | 68.7 | 72.4 | 0.515 |
| sentence-plain | ko→en | bm25 | 44.8 | 70.9 | 77.6 | 0.561 |
| sentence-plain | ko→en | append | 39.6 | 68.7 | 72.4 | 0.515 |
| sentence-plain | ko→en | rrf | 48.5 | 77.6 | 84.3 | 0.621 |
| sentence-plain | ko 벡터 + 번역 BM25 | rrf (BM25×1) | 57.5 | 83.6 | 87.3 | 0.683 |
| sentence-plain | ko 벡터 + 번역 BM25 | rrf (BM25×0.5) | 56.7 | 83.6 | 88.1 | 0.683 |
| sentence-title | ko | vector | 61.2 | 76.9 | 84.3 | 0.691 |
| sentence-title | ko | bm25 | 17.2 | 29.9 | 37.3 | 0.232 |
| sentence-title | ko | append | 61.2 | 76.9 | 84.3 | 0.691 |
| sentence-title | ko | rrf | 50.7 | 70.1 | 79.9 | 0.593 |
| sentence-title | en | vector | 68.7 | 85.8 | 90.3 | 0.762 |
| sentence-title | en | bm25 | 67.9 | 82.8 | 91.8 | 0.748 |
| sentence-title | en | append | 68.7 | 85.8 | 90.3 | 0.762 |
| sentence-title | en | rrf | 70.1 | 91.0 | 98.5 | 0.787 |
| sentence-title | ko→en | vector | 48.5 | 68.7 | 74.6 | 0.574 |
| sentence-title | ko→en | bm25 | 44.8 | 70.9 | 77.6 | 0.561 |
| sentence-title | ko→en | append | 48.5 | 68.7 | 74.6 | 0.574 |
| sentence-title | ko→en | rrf | 50.7 | 76.1 | 83.6 | 0.612 |
| sentence-title | ko 벡터 + 번역 BM25 | rrf (BM25×1) | 59.0 | 81.3 | 89.6 | 0.691 |
| sentence-title | ko 벡터 + 번역 BM25 | rrf (BM25×0.5) | 58.2 | 85.1 | 91.0 | 0.692 |
