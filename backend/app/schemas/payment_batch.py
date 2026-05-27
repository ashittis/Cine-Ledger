from pydantic import BaseModel
from datetime import datetime
from decimal import Decimal


class PaymentBatchCreate(BaseModel):
    note: str = ""
    entry_ids: list[str]


class PaymentBatchUpdate(BaseModel):
    note: str | None = None
    add_entry_ids: list[str] = []
    remove_entry_ids: list[str] = []


class PaymentBatchMemberOut(BaseModel):
    id: str
    entry_number: int
    entry_date: str
    vendor_name: str
    description: str
    amount_to_be_paid: Decimal
    gst_amount: Decimal
    tds_amount: Decimal
    net_payable: Decimal
    status: str

    model_config = {"from_attributes": True}


class PaymentBatchOut(BaseModel):
    id: str
    project_id: str
    note: str
    created_at: datetime
    released_at: datetime | None
    created_by_id: str
    member_count: int = 0
    total_amount: Decimal = Decimal(0)
    total_gst: Decimal = Decimal(0)
    total_tds: Decimal = Decimal(0)
    total_net_payable: Decimal = Decimal(0)
    members: list[PaymentBatchMemberOut] = []

    model_config = {"from_attributes": True}
