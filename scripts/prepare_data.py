"""Làm sạch bộ Skytrax Airline Reviews và đóng gói dữ liệu cho dashboard.

Đầu vào : data/raw/capstone_airline_reviews3.xlsx
          (Kaggle: efehandanisman/skytrax-airline-reviews)
Đầu ra  : dist/data.js                              dữ liệu nén cho dashboard (chạy offline)
          data/processed/reviews_clean.csv          từng review đã làm sạch (bỏ cột văn bản tự do)
          data/processed/airline_category_summary.csv  tổng hợp hãng × tiêu chí (dạng long, cho Tableau/Power BI)
          data/processed/cleaning_report.txt        nhật ký các bước làm sạch

Chạy: python scripts/prepare_data.py
"""
from pathlib import Path
import json
import sys

import pandas as pd

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')  # console Windows mặc định cp1252

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'data' / 'raw' / 'capstone_airline_reviews3.xlsx'
PROCESSED = ROOT / 'data' / 'processed'
DIST = ROOT / 'dist'

CATEGORIES = ['seat_comfort', 'cabin_service', 'food_bev',
              'entertainment', 'ground_service', 'value_for_money']
UNKNOWN = 'Không rõ'
CABIN_ORDER = ['Economy Class', 'Premium Economy', 'Business Class', 'First Class', UNKNOWN]
TRAVELLER_ORDER = ['Solo Leisure', 'Couple Leisure', 'Family Leisure', 'Business', UNKNOWN]
YEAR_BASE = 2000
RECORD_WIDTH = 13


def b36(n: int, width: int) -> str:
    digits = '0123456789abcdefghijklmnopqrstuvwxyz'
    out = ''
    for _ in range(width):
        out = digits[n % 36] + out
        n //= 36
    if n:
        raise ValueError('Giá trị vượt quá độ rộng mã hóa')
    return out


def main() -> None:
    log = []

    def note(msg: str) -> None:
        print(msg)
        log.append(msg)

    df = pd.read_excel(RAW)
    note(f'Đọc tệp gốc: {len(df):,} dòng, {df.shape[1]} cột.')

    df = df.dropna(how='all')
    note(f'Bỏ dòng trống hoàn toàn (tệp gốc xen kẽ dòng trống): còn {len(df):,} dòng.')

    before = len(df)
    df = df.drop_duplicates()
    note(f'Bỏ {before - len(df):,} review trùng lặp hoàn toàn: còn {len(df):,} review.')

    before = len(df)
    df = df[df['airline'].notna()]
    note(f'Bỏ {before - len(df):,} dòng thiếu tên hãng.')

    df['airline'] = df['airline'].astype(str).str.strip()
    df['year'] = df['review_date'].astype(str).str.extract(r'(\d{4})')[0].astype('Int64')
    before = len(df)
    df = df[df['year'].notna()]
    note(f'Lấy năm từ review_date (vd "8th May 2019"); bỏ {before - len(df):,} dòng không đọc được năm.')
    df['review_date'] = pd.to_datetime(
        df['review_date'].astype(str).str.replace(r'(\d+)(st|nd|rd|th)', r'\1', regex=True),
        format='%d %B %Y', errors='coerce')

    for col in CATEGORIES:
        bad = df[col].notna() & ~df[col].isin([1, 2, 3, 4, 5])
        if bad.any():
            note(f'{col}: {int(bad.sum())} giá trị ngoài 1–5 → coi là thiếu.')
            df.loc[bad, col] = pd.NA
        df[col] = df[col].astype('Int64')
    bad = df['overall'].notna() & ~df['overall'].isin(range(1, 11))
    if bad.any():
        note(f'overall: {int(bad.sum())} giá trị ngoài 1–10 → coi là thiếu.')
        df.loc[bad, 'overall'] = pd.NA
    df['overall'] = df['overall'].astype('Int64')

    df['recommended'] = df['recommended'].map({'yes': 1, 'no': 0}).astype('Int64')
    df['cabin'] = df['cabin'].fillna(UNKNOWN)
    df['traveller_type'] = df['traveller_type'].fillna(UNKNOWN)
    unexpected = set(df['cabin']) - set(CABIN_ORDER) | set(df['traveller_type']) - set(TRAVELLER_ORDER)
    if unexpected:
        raise SystemExit(f'Giá trị phân loại chưa biết: {unexpected}')

    note('Tỷ lệ thiếu theo tiêu chí (giữ nguyên, không điền giá trị; mỗi tiêu chí đếm riêng số lượt chấm):')
    for col in CATEGORIES + ['overall', 'recommended']:
        note(f'  {col:<16} thiếu {df[col].isna().mean():6.1%}  ({df[col].notna().sum():,} lượt chấm)')
    no_category = df[CATEGORIES].isna().all(axis=1).sum()
    no_score = df[CATEGORIES + ['overall', 'recommended']].isna().all(axis=1).sum()
    note(f'{no_category:,} review không chấm tiêu chí nào: {no_category - no_score:,} vẫn có overall hoặc recommended, '
         f'{no_score:,} không có điểm nào (chỉ được tính vào số review).')
    text = df['customer_review'].astype(str).str.replace(r'^.*?\|\s*', '', regex=True).str.lower().str.split().str.join(' ')
    repeated = df.assign(text=text)[text.str.len() > 60].duplicated(['airline', 'text']).sum()
    note(f'{repeated:,} review cùng hãng, cùng nội dung nhưng khác ngày, người viết hoặc điểm: giữ lại vì quá ít để đổi kết quả.')

    df = df.sort_values(['airline', 'review_date'], ascending=[True, False]).reset_index(drop=True)
    airlines = sorted(df['airline'].unique(), key=str.casefold)
    note(f'Kết quả: {len(df):,} review, {len(airlines)} hãng, năm {df.year.min()}–{df.year.max()}.')

    # ---------- 1. Dữ liệu nén cho dashboard ----------
    # Mỗi review = 13 ký tự: hãng(2, base36) cabin(1) traveller(1) năm-2000(1, base36)
    # 6 điểm tiêu chí (0 = thiếu) overall(1: 0 = thiếu, 1–9, a = 10) recommended(1: 0 thiếu, 1 no, 2 yes)
    a_idx = {a: i for i, a in enumerate(airlines)}
    c_idx = {c: i for i, c in enumerate(CABIN_ORDER)}
    t_idx = {t: i for i, t in enumerate(TRAVELLER_ORDER)}
    parts = []
    for r in df.itertuples(index=False):
        rec = (b36(a_idx[r.airline], 2) + str(c_idx[r.cabin]) + str(t_idx[r.traveller_type])
               + b36(int(r.year) - YEAR_BASE, 1)
               + ''.join('0' if pd.isna(getattr(r, c)) else str(int(getattr(r, c))) for c in CATEGORIES)
               + ('0' if pd.isna(r.overall) else b36(int(r.overall), 1))
               + ('0' if pd.isna(r.recommended) else str(int(r.recommended) + 1)))
        assert len(rec) == RECORD_WIDTH
        parts.append(rec)
    payload = {
        'source': 'Skytrax Airline Reviews (Kaggle: efehandanisman/skytrax-airline-reviews), scraped spring 2019',
        'reviews': len(df),
        'airlines': airlines,
        'cabins': CABIN_ORDER,
        'travellers': TRAVELLER_ORDER,
        'yearBase': YEAR_BASE,
        'yearMin': int(df.year.min()),
        'yearMax': int(df.year.max()),
        'width': RECORD_WIDTH,
        'categories': CATEGORIES,
        'rows': ''.join(parts),
    }
    js = ('/* Tạo tự động bởi scripts/prepare_data.py. Không sửa tay. */\n'
          '(function(root){root.SKYTRAX_DATA=' + json.dumps(payload, ensure_ascii=False, separators=(',', ':'))
          + ';})(typeof globalThis!=="undefined"?globalThis:this);\n')
    (DIST / 'data.js').write_text(js, encoding='utf-8')
    note(f'Ghi dist/data.js ({len(js) / 1024:,.0f} KB).')

    # ---------- 2. CSV đã làm sạch ----------
    PROCESSED.mkdir(parents=True, exist_ok=True)
    clean_cols = ['airline', 'review_date', 'year', 'cabin', 'traveller_type', 'route', 'aircraft',
                  *CATEGORIES, 'overall', 'recommended']
    df[clean_cols].to_csv(PROCESSED / 'reviews_clean.csv', index=False, encoding='utf-8-sig')

    # ---------- 3. Tổng hợp hãng × tiêu chí (dạng long) ----------
    long = df.melt(id_vars='airline', value_vars=CATEGORIES, var_name='category', value_name='score')
    long = long.dropna(subset=['score'])
    agg = (long.groupby(['airline', 'category'])['score']
               .agg(avg_score='mean', response_count='size').reset_index())
    agg = agg.merge(df.groupby('airline').size().rename('total_reviews'), on='airline')
    agg['avg_score'] = agg['avg_score'].round(4)
    agg.to_csv(PROCESSED / 'airline_category_summary.csv', index=False, encoding='utf-8-sig')
    note(f'Ghi data/processed/reviews_clean.csv và airline_category_summary.csv ({len(agg)} dòng).')

    (PROCESSED / 'cleaning_report.txt').write_text('\n'.join(log) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
