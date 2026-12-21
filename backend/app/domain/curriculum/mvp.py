"""Learner catalog policy. Staff authoring and historical subjects remain generic."""

SUBJECT = "english"
GRADES = range(1, 11)


def catalog_params() -> dict[str, str | int]:
    return {"mvp_subject": SUBJECT, "first_grade": GRADES.start, "last_grade": GRADES.stop - 1}
