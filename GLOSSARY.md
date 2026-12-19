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

**Product**:
A kind of goods that the shop keeps in stock, with a name, a SKU and a unit.
_Avoid_: Item, article, good

**SKU**:
The unique code that identifies a product. The system assigns it; employees do not choose it.
_Avoid_: Article number, product code

**Unit**:
What the quantity of a product is measured in: pieces, kilograms, litres or metres.
_Avoid_: Measure, unit of measure

**Movement**:
A recorded change in the stock of one product, made by one employee. Every movement is a receipt, a withdrawal or an adjustment.
_Avoid_: Transaction, operation, stock change

**Receipt**:
A movement that brings a quantity of a product into stock.
_Avoid_: Delivery, arrival, income

**Withdrawal**:
A movement that takes a quantity of a product out of stock for any reason, including a sale, damage or loss.
_Avoid_: Write-off, issue, expense

**Stock**:
The quantity of a product that the shop has now. It is never negative.
_Avoid_: Balance, remainder, inventory

**Adjustment**:
A movement that brings the stock of a product in line with the quantity an admin has actually counted. It can raise or lower the stock.
_Avoid_: Correction, stocktake, inventory count

**Deactivated product**:
A product that the shop no longer keeps. It has no stock and takes no movements. Its history stays, and it can be activated again.
_Avoid_: Deleted product, archived product
