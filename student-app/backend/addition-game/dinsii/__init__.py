"""Dinsii — Cognitive Maths: adaptive addition learning engine.

Package layout
--------------
config     central settings and learning-rule constants
stages     the 60 learning stages and operand generation
questions  12 interaction formats, answer checking, hints
mastery    mastery calculation and stage unlocking
storage    JSON persistence (locking, atomic writes, backups)
attempts   web game-session management
api        FastAPI application (create_app)
"""
