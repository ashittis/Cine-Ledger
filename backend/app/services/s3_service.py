import uuid
import boto3
from botocore.exceptions import ClientError
from app.config import settings

_s3 = None


def get_s3_client():
    global _s3
    if _s3 is None:
        _s3 = boto3.client(
            "s3",
            region_name=settings.AWS_REGION,
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
        )
    return _s3


def upload_file(file_bytes: bytes, key: str, content_type: str) -> str:
    s3 = get_s3_client()
    s3.put_object(
        Bucket=settings.S3_BUCKET_NAME,
        Key=key,
        Body=file_bytes,
        ContentType=content_type,
    )
    return key


def get_presigned_url(
    key: str,
    expires_in: int = 3600,
    *,
    response_content_type: str | None = None,
    response_disposition: str | None = None,
) -> str:
    """Presigned GET URL. `response_content_type` / `response_disposition`
    override the Content-Type / Content-Disposition S3 returns — used to force
    inline rendering (or an attachment download) regardless of how the object
    was stored."""
    s3 = get_s3_client()
    params: dict = {"Bucket": settings.S3_BUCKET_NAME, "Key": key}
    if response_content_type:
        params["ResponseContentType"] = response_content_type
    if response_disposition:
        params["ResponseContentDisposition"] = response_disposition
    return s3.generate_presigned_url(
        "get_object",
        Params=params,
        ExpiresIn=expires_in,
    )


def delete_file(key: str):
    s3 = get_s3_client()
    try:
        s3.delete_object(Bucket=settings.S3_BUCKET_NAME, Key=key)
    except ClientError:
        pass


def download_file(key: str) -> bytes:
    s3 = get_s3_client()
    response = s3.get_object(Bucket=settings.S3_BUCKET_NAME, Key=key)
    return response["Body"].read()


def build_document_key(project_id: str, entry_id: str, file_name: str) -> str:
    ext = file_name.rsplit(".", 1)[-1] if "." in file_name else "bin"
    return f"documents/{project_id}/{entry_id}/{uuid.uuid4()}.{ext}"


def build_sheet_key(project_id: str, date_str: str) -> str:
    return f"sheets/{project_id}/{date_str}.xlsx"
