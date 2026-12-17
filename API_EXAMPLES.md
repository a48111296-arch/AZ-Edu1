# API quick reference

All JSON requests use `Content-Type: application/json`.

## Register a student
POST `/api/auth/register`
```json
{
  "fullName": "Student Name",
  "phone": "01000000000",
  "password": "a-long-password-at-least-10",
  "role": "student",
  "educationTrack": "general",
  "grade": "Grade 1 Secondary"
}
```

## Register a teacher
POST `/api/auth/register`
```json
{
  "fullName": "Teacher Name",
  "phone": "01000000001",
  "password": "a-long-password-at-least-10",
  "role": "teacher",
  "subject": "Mathematics"
}
```

## Login
POST `/api/auth/login`
```json
{ "phone": "01000000000", "password": "a-long-password-at-least-10" }
```

## Owner overview
GET `/api/owner/overview`
Header: `Authorization: Bearer <JWT>`
Only users with the `owner` role can access it.
