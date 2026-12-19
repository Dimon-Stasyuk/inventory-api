# Inventory

Tracks the stock of a small shop. Its employees are the only people who use it.

## Language

**Employee**:
A person who works for the shop and signs in to the system under their own username. Every employee is either an admin or a storekeeper.
_Avoid_: User, account, worker, staff member

**Admin**:
An employee who manages the other employees, for example by creating them, and can also do everything a storekeeper can.
_Avoid_: Administrator, manager, owner

**Storekeeper**:
An employee who works with the stock and does not manage employees.
_Avoid_: Warehouse worker, clerk

**Deactivated employee**:
An employee who no longer has access to the system, for example after leaving the shop. Their record stays, and their access can be restored.
_Avoid_: Deleted employee, blocked employee
