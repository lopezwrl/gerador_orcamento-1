from datetime import datetime
from pathlib import Path
import re
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from .paths import INSTANCE_DIR

EXPORTS_DIR = INSTANCE_DIR / "exports"

_HEADER_FILL = PatternFill("solid", fgColor="1E2A6E")
_SUB_FILL = PatternFill("solid", fgColor="EFF6FF")
_TH_FILL = PatternFill("solid", fgColor="2563EB")
_ZEBRA_FILL = PatternFill("solid", fgColor="F8FAFC")
_BEST_FILL = PatternFill("solid", fgColor="ECFDF5")
_TOTAL_FILL = PatternFill("solid", fgColor="E2E8F0")

_THIN = Side(border_style="thin", color="CBD5E1")
_BORDER = Border(left=_THIN, right=_THIN, top=_THIN, bottom=_THIN)
_CURRENCY_FMT = '"R$" #,##0.00'


def _slug(texto):
    limpo = re.sub(r"[^a-zA-Z0-9_-]+", "_", (texto or "orcamento").strip())
    return (limpo.strip("_") or "orcamento")[:48]


def _ajustar_larguras(ws, max_width=54):
    for col in ws.columns:
        letra = get_column_letter(col[0].column)
        maior = 10
        for cell in col:
            if cell.row <= 2:
                continue
            val = str(cell.value or "")
            if val.startswith("="):
                val = "R$ 99.999,99"
            maior = max(maior, len(val) + 3)
        ws.column_dimensions[letra].width = min(maior, max_width)


def gerar_excel_comparacao(produto, produtos, solicitante="", limite=30):
    """Gera planilha .xlsx formatada para comparativo de cotações."""
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    caminho = EXPORTS_DIR / f"cotacao_{_slug(produto)}_{ts}.xlsx"

    itens = [p for p in (produtos or []) if float(p.get("preco") or 0) > 0]
    itens = sorted(itens, key=lambda p: float(p.get("preco") or 0))[:limite]

    wb = Workbook()
    ws = wb.active
    ws.title = "Comparativo"
    ws.views.sheetView[0].showGridLines = True

    ws.merge_cells("A1:G1")
    ws["A1"] = f"ORÇATECH — COMPARATIVO DE COTAÇÕES: {produto.upper()}"
    ws["A1"].font = Font(name="Calibri", size=14, bold=True, color="FFFFFF")
    ws["A1"].fill = _HEADER_FILL
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 30

    ws.merge_cells("A2:G2")
    ws["A2"] = (
        f"Solicitante: {solicitante or 'OrçaTech'}   |   "
        f"Emitido em: {datetime.now().strftime('%d/%m/%Y %H:%M')}   |   "
        f"Ofertas analisadas: {len(itens)}"
    )
    ws["A2"].font = Font(name="Calibri", size=10, bold=True, color="1E2A6E")
    ws["A2"].fill = _SUB_FILL
    ws["A2"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[2].height = 22

    header_row = 7
    start_row = header_row + 1
    end_row = max(start_row, start_row + len(itens) - 1)

    resumo_labels = [
        ("A4", "Menor Preço", f"=MIN(E{start_row}:E{end_row})" if itens else 0, "059669"),
        ("C4", "Preço Médio", f"=AVERAGE(E{start_row}:E{end_row})" if itens else 0, "1E2A6E"),
        ("E4", "Maior Preço", f"=MAX(E{start_row}:E{end_row})" if itens else 0, "7C3AED"),
        ("G4", "Economia Máx.", f"=E4-A4" if itens else 0, "059669"),
    ]
    for col_cell, titulo, formula, cor in resumo_labels:
        ws[col_cell] = titulo
        ws[col_cell].font = Font(name="Calibri", size=9, bold=True, color="64748B")
        col_idx = ws[col_cell].column
        val_cell = ws.cell(row=5, column=col_idx, value=formula)
        val_cell.font = Font(name="Calibri", size=12, bold=True, color=cor)
        val_cell.number_format = _CURRENCY_FMT
        val_cell.alignment = Alignment(horizontal="left", vertical="center")
    ws.row_dimensions[5].height = 22

    headers = ["#", "Loja", "Produto / Modelo", "Classificação", "Preço (R$)", "Diferença p/ Menor", "Link da Oferta"]
    for idx, h in enumerate(headers, start=1):
        c = ws.cell(row=header_row, column=idx, value=h)
        c.font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        c.fill = _TH_FILL
        c.alignment = Alignment(horizontal="center" if idx in (1, 5, 6) else "left", vertical="center")
        c.border = _BORDER
    ws.row_dimensions[header_row].height = 24
    ws.freeze_panes = f"A{start_row}"

    for pos, item in enumerate(itens, start=1):
        r = header_row + pos
        preco = round(float(item.get("preco") or 0), 2)
        link = (item.get("link") or "").strip()
        row_fill = _BEST_FILL if pos == 1 else (_ZEBRA_FILL if pos % 2 == 0 else PatternFill(fill_type=None))

        vals = [
            pos,
            item.get("site") or "",
            item.get("nome") or "",
            item.get("tipo") or "Custo Benefício",
            preco,
            f"=E{r}-$A$5" if itens else 0,
            "Abrir oferta" if link else "—",
        ]
        for col_idx, val in enumerate(vals, start=1):
            c = ws.cell(row=r, column=col_idx, value=val)
            c.border = _BORDER
            if row_fill.fill_type:
                c.fill = row_fill
            c.font = Font(
                name="Calibri",
                size=10,
                bold=(pos == 1 and col_idx in (2, 5)),
                color="059669" if (pos == 1 and col_idx == 5) else ("2563EB" if col_idx == 7 and link else "0F172A"),
                underline="single" if (col_idx == 7 and link) else None,
            )
            if col_idx == 1:
                c.alignment = Alignment(horizontal="center", vertical="center")
            elif col_idx in (5, 6):
                c.number_format = _CURRENCY_FMT
                c.alignment = Alignment(horizontal="right", vertical="center")
            else:
                c.alignment = Alignment(horizontal="left", vertical="center", wrap_text=(col_idx == 3))
            if col_idx == 7 and link:
                c.hyperlink = link
        ws.row_dimensions[r].height = 22

    _ajustar_larguras(ws, max_width=56)
    ws.column_dimensions["A"].width = 6
    ws.column_dimensions["C"].width = 52
    wb.save(caminho)
    return str(caminho)


def gerar_excel_orcamento(orcamento):
    """Gera planilha .xlsx formal de um orçamento salvo (com fórmulas de subtotal e total)."""
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    caminho = EXPORTS_DIR / f"orcamento_{_slug(orcamento.numero)}.xlsx"

    wb = Workbook()
    ws = wb.active
    ws.title = "Orçamento"
    ws.views.sheetView[0].showGridLines = True

    ws.merge_cells("A1:G1")
    ws["A1"] = f"ORÇAMENTO FORMAL {orcamento.numero}"
    ws["A1"].font = Font(name="Calibri", size=14, bold=True, color="FFFFFF")
    ws["A1"].fill = _HEADER_FILL
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 30

    meta = [
        ("Solicitante:", orcamento.solicitante or "—", "Status:", orcamento.status.replace("_", " ").title()),
        ("Validade:", orcamento.validade.strftime("%d/%m/%Y") if orcamento.validade else "—", "Emitido em:", datetime.now().strftime("%d/%m/%Y %H:%M")),
        ("Condições:", orcamento.condicoes_comerciais or "A combinar", "Observações:", orcamento.observacoes or "—"),
    ]
    for offset, (k1, v1, k2, v2) in enumerate(meta, start=2):
        ws.cell(row=offset, column=1, value=k1).font = Font(name="Calibri", size=10, bold=True, color="475569")
        ws.merge_cells(start_row=offset, start_column=2, end_row=offset, end_column=4)
        ws.cell(row=offset, column=2, value=v1).font = Font(name="Calibri", size=10, color="0F172A")
        ws.cell(row=offset, column=5, value=k2).font = Font(name="Calibri", size=10, bold=True, color="475569")
        ws.merge_cells(start_row=offset, start_column=6, end_row=offset, end_column=7)
        ws.cell(row=offset, column=6, value=v2).font = Font(name="Calibri", size=10, color="0F172A")
        ws.row_dimensions[offset].height = 20

    header_row = 6
    headers = ["#", "Produto", "Fornecedor", "Qtd", "Unitário (R$)", "Frete (R$)", "Subtotal (R$)"]
    for idx, h in enumerate(headers, start=1):
        c = ws.cell(row=header_row, column=idx, value=h)
        c.font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        c.fill = _TH_FILL
        c.alignment = Alignment(horizontal="center" if idx in (1, 4) else ("right" if idx >= 5 else "left"), vertical="center")
        c.border = _BORDER
    ws.row_dimensions[header_row].height = 24
    ws.freeze_panes = "A7"

    itens = list(orcamento.itens or [])
    for pos, it in enumerate(itens, start=1):
        r = header_row + pos
        qtd = int(it.quantidade or 1)
        unit = float(it.preco_unitario or 0)
        frete = float(it.frete or 0)
        vals = [pos, it.nome_produto, it.fornecedor_nome, qtd, unit, frete, f"=D{r}*E{r}+F{r}"]
        fill = _ZEBRA_FILL if pos % 2 == 0 else PatternFill(fill_type=None)
        for col_idx, val in enumerate(vals, start=1):
            c = ws.cell(row=r, column=col_idx, value=val)
            c.border = _BORDER
            if fill.fill_type:
                c.fill = fill
            c.font = Font(name="Calibri", size=10, bold=(col_idx == 7), color="0F172A")
            if col_idx in (1, 4):
                c.alignment = Alignment(horizontal="center", vertical="center")
            elif col_idx >= 5:
                c.number_format = _CURRENCY_FMT
                c.alignment = Alignment(horizontal="right", vertical="center")
            else:
                c.alignment = Alignment(horizontal="left", vertical="center", wrap_text=(col_idx == 2))
        ws.row_dimensions[r].height = 22

    total_row = header_row + len(itens) + 1
    ws.merge_cells(start_row=total_row, start_column=1, end_row=total_row, end_column=6)
    lbl = ws.cell(row=total_row, column=1, value="TOTAL GERAL DO ORÇAMENTO")
    lbl.font = Font(name="Calibri", size=11, bold=True, color="1E2A6E")
    lbl.alignment = Alignment(horizontal="right", vertical="center")
    lbl.fill = _TOTAL_FILL
    for col_idx in range(1, 7):
        ws.cell(row=total_row, column=col_idx).border = _BORDER
        ws.cell(row=total_row, column=col_idx).fill = _TOTAL_FILL

    tot = ws.cell(
        row=total_row,
        column=7,
        value=f"=SUM(G{header_row + 1}:G{total_row - 1})" if itens else 0,
    )
    tot.font = Font(name="Calibri", size=11, bold=True, color="059669")
    tot.number_format = _CURRENCY_FMT
    tot.alignment = Alignment(horizontal="right", vertical="center")
    tot.fill = _TOTAL_FILL
    tot.border = _BORDER
    ws.row_dimensions[total_row].height = 26

    _ajustar_larguras(ws, max_width=52)
    ws.column_dimensions["A"].width = 6
    ws.column_dimensions["B"].width = 48
    wb.save(caminho)
    return str(caminho)
