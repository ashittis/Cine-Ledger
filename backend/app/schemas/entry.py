from pydantic import BaseModel
from datetime import datetime, date
from decimal import Decimal
from app.models.entry import EntryStatus, PaymentMode


class EntryCreate(BaseModel):
    entry_date: date
    vendor_name: str
    category: str
    description: str
    department: str | None = None
    budget_allocated: Decimal = Decimal(0)
    total_bill_amount: Decimal
    advance_paid: Decimal = Decimal(0)
    amount_to_be_paid: Decimal
    gst_amount: Decimal = Decimal(0)
    tds_amount: Decimal = Decimal(0)
    bank_account_name: str = ""
    bank_account_number: str = ""
    ifsc_code: str = ""
    pan_number: str = ""
    gst_number: str = ""
    has_bill_copy: bool = False
    has_aadhar_gst_copy: bool = False
    payment_mode: PaymentMode


class EntryUpdate(BaseModel):
    vendor_name: str | None = None
    category: str | None = None
    description: str | None = None
    department: str | None = None
    budget_allocated: Decimal | None = None
    total_bill_amount: Decimal | None = None
    advance_paid: Decimal | None = None
    amount_to_be_paid: Decimal | None = None
    gst_amount: Decimal | None = None
    tds_amount: Decimal | None = None
    bank_account_name: str | None = None
    bank_account_number: str | None = None
    ifsc_code: str | None = None
    pan_number: str | None = None
    gst_number: str | None = None
    has_bill_copy: bool | None = None
    has_aadhar_gst_copy: bool | None = None
    payment_mode: PaymentMode | None = None


class FlagRequest(BaseModel):
    note: str


class DocumentOut(BaseModel):
    id: str
    file_name: str
    mime_type: str
    size_bytes: int
    uploaded_at: datetime

    model_config = {"from_attributes": True}


class AuditLogOut(BaseModel):
    id: str
    action: str
    created_at: datetime
    user_name: str = ""

    model_config = {"from_attributes": True}


class EntryOut(BaseModel):
    id: str
    entry_number: int
    project_id: str
    entry_date: date
    vendor_name: str
    category: str
    description: str
    department: str | None
    budget_allocated: Decimal
    total_bill_amount: Decimal
    advance_paid: Decimal
    balance_amt_payable: Decimal
    amount_to_be_paid: Decimal
    gst_amount: Decimal
    tds_amount: Decimal
    net_payable: Decimal
    bank_account_name: str
    bank_account_number: str
    ifsc_code: str
    pan_number: str
    gst_number: str
    has_bill_copy: bool
    has_aadhar_gst_copy: bool
    payment_mode: PaymentMode
    status: EntryStatus
    flag_note: str | None
    created_by_id: str
    reviewed_by_id: str | None
    submitted_at: datetime | None
    reviewed_at: datetime | None
    released_at: datetime | None
    created_at: datetime
    updated_at: datetime
    documents: list[DocumentOut] = []
    audit_logs: list[AuditLogOut] = []
    created_by_name: str = ""

    model_config = {"from_attributes": True}


class EntryListResponse(BaseModel):
    entries: list[EntryOut]
    total: int
    page: int
    pages: int
    total_amount: Decimal = Decimal(0)
    total_gst: Decimal = Decimal(0)
    total_net_payable: Decimal = Decimal(0)
