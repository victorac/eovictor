const ptBR: Record<string, string> = {
  // Operation categories
  "category.BUY": "Compra",
  "category.SELL": "Venda",
  "category.DIVIDEND": "Dividendo",
  "category.JCP": "J. s/ Capital Próprio",
  "category.INCOME": "Rendimento",
  "category.REDEMPTION": "Resgate",
  "category.BONIFICATION": "Bonificação",
  "category.SPLIT": "Desdobro",
  "category.SPINOFF": "Cisão",
  "category.MERGER": "Incorporação",
  "category.FRACTIONAL_AUCTION": "Leilão de Fração",
  "category.OTHER": "Outro",

  // Source types
  "source.BROKERAGE_NOTE": "Nota de corretagem",
  "source.OPERATIONS_FILE": "Arquivo de operações",
  "source.MANUAL": "Manual",

  // Direction
  "direction.CREDIT": "Crédito",
  "direction.DEBIT": "Débito",

  // Market type
  "market.SWING": "Swing Trade",
  "market.DAY_TRADE": "Day Trade",

  // Asset types
  "assetType.ACAO": "Ação",
  "assetType.FII": "FII",
  "assetType.ETF": "ETF",
  "assetType.BDR": "BDR",
  "assetType.OTHER": "Outro",

  // Navigation / tabs
  "tab.portfolio": "Carteira",
  "tab.operations": "Operações",
  "tab.events": "Eventos",
  "tab.tax": "IR",

  // Actions
  "action.import": "Importar",
  "action.importNote": "Importar nota",
  "action.importFile": "Importar arquivo",
  "action.delete": "Excluir",
  "action.edit": "Editar",
  "action.save": "Salvar",
  "action.cancel": "Cancelar",
  "action.link": "Vincular",
  "action.unlink": "Desvincular",
  "action.confirm": "Confirmar",

  // Labels
  "label.date": "Data",
  "label.ticker": "Ticker",
  "label.sourceTicker": "Ticker origem",
  "label.targetTicker": "Ticker destino",
  "label.quantity": "Quantidade",
  "label.sourceQuantity": "Qtde. origem (na data)",
  "label.unitPrice": "Preço unit.",
  "label.totalValue": "Valor total",
  "label.allocatedCost": "Custo alocado",
  "label.netValue": "Valor líquido",
  "label.ratio": "Proporção (target/source)",
  "label.valueTransferPct": "% custo transferido",
  "label.relatedAsset": "Ativo contraparte",
  "label.source": "Origem",
  "label.brokerageNote": "Nota de corretagem",
  "label.institution": "Instituição",
  "label.operations": "Operações",
  "label.broker": "Corretora",
  "label.clearingFee": "Taxa de liquidação",
  "label.emolument": "Emolumentos",
  "label.iss": "ISS",
  "label.otherFees": "Outras taxas",
  "label.totalFees": "Total de taxas",

  // Messages
  "msg.loading": "Carregando…",
  "msg.noOperations": "Nenhuma operação encontrada.",
  "msg.importSuccess": "importadas com sucesso.",
  "msg.linked": "Vinculada",
  "msg.suggestedLink": "Possível correspondência",
  "msg.incompleteOperation": "Operação incompleta",
};

export function t(key: string): string {
  return ptBR[key] ?? key;
}

export const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const fmtDate = (d: string) =>
  new Date(d + "T12:00:00").toLocaleDateString("pt-BR");

export function fmtBrlShort(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `R$${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000) return `R$${(v / 1_000).toFixed(0)}k`;
  return brl(v);
}

export function brlCompact(v: number): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    const m = (abs / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
    return `${sign}R$ ${m}M`;
  }
  if (abs >= 100_000) {
    const k = (abs / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
    return `${sign}R$ ${k}k`;
  }
  return brl(v);
}
