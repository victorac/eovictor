"""Seed admin and agent users on startup."""
import logging

from sqlalchemy.orm import Session

from app.auth import hash_password
from app.config import settings
from app.models.user import User

log = logging.getLogger(__name__)


def seed_users(db: Session) -> None:
    if settings.admin_email and settings.admin_password:
        admin = db.query(User).filter(User.email == settings.admin_email.lower()).first()
        if not admin:
            admin = User(
                email=settings.admin_email.lower(),
                hashed_password=hash_password(settings.admin_password),
                is_admin=True,
            )
            db.add(admin)
            log.info("Seeded admin user: %s", settings.admin_email)
    db.commit()


_AGENT_SEEDS = [
    {
        "name": "Valor & Dividendos",
        "description": "Foco em renda passiva e empresas de alta qualidade",
        "objectives": (
            "Maximizar dividendos e JCP com grandes bancos, utilities e FIIs de logística. "
            "Priorizar empresas com histórico consistente de pagamentos, alto dividend yield "
            "e balanço sólido. Manter caixa mínimo para maximizar exposição a ativos geradores "
            "de renda. Preferir ações de baixa volatilidade e alto free float."
        ),
        "initial_capital": 200_000.0,
    },
    {
        "name": "Momentum Tech",
        "description": "Crescimento e análise técnica",
        "objectives": (
            "Capturar tendências de alta com foco em tecnologia, saúde e empresas de crescimento "
            "na B3. Usar momentum de preço e indicadores técnicos (RSI, médias móveis) para "
            "timing de entrada e saída. Aceitar maior volatilidade em troca de retorno potencial "
            "superior. Rota ativamente para setores com momentum positivo no curto prazo."
        ),
        "initial_capital": 150_000.0,
    },
    {
        "name": "Conservador Diversificado",
        "description": "Baixo risco e diversificação setorial",
        "objectives": (
            "Montar carteira defensiva com setores não-correlacionados: utilities, "
            "telecomunicações, alimentos e bebidas, FIIs de papel e CRI/CRA. Priorizar "
            "empresas com balanço sólido, baixa alavancagem e receitas recorrentes. "
            "Preservação de capital é o objetivo primário. Evitar concentração em setores "
            "cíclicos ou ativos com alta correlação com commodities."
        ),
        "initial_capital": 100_000.0,
    },
]


def seed_agents(db: Session) -> None:
    from app.models.agent import Agent, AgentStatus
    from app.services.agent_service import create_virtual_user

    if db.query(Agent).count() > 0:
        return

    for data in _AGENT_SEEDS:
        virtual_user = create_virtual_user(db, data["name"])
        agent = Agent(
            virtual_user_id=virtual_user.id,
            name=data["name"],
            description=data["description"],
            objectives=data["objectives"],
            initial_capital=data["initial_capital"],
            cash_balance=data["initial_capital"],
            status=AgentStatus.ACTIVE,
        )
        db.add(agent)
        log.info("Seeded agent: %s", data["name"])

    db.commit()
