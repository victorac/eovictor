from sqlalchemy.orm import Session

from app.models.asset import Asset, AssetType


_ETF_PREFIXES = {"BOVA", "SMAL", "IVVB", "HASH", "GOLD", "DIVO", "FIND", "SPXI", "XFIX", "FIXA", "BBOV"}


def infer_asset_type(ticker: str) -> AssetType:
    t = ticker.upper()
    if t.endswith("34") or t.endswith("35") or t.endswith("32") or t.endswith("33"):
        return AssetType.BDR
    if t.endswith("11"):
        return AssetType.ETF if t[:4] in _ETF_PREFIXES else AssetType.FII
    return AssetType.ACAO


def get_or_create_asset(
    db: Session,
    ticker: str,
    asset_type: AssetType | None = None,
    name: str | None = None,
) -> Asset:
    asset = db.query(Asset).filter(Asset.ticker == ticker).first()
    if not asset:
        asset = Asset(
            ticker=ticker,
            asset_type=asset_type or infer_asset_type(ticker),
            name=name,
        )
        db.add(asset)
        db.flush()
    return asset
