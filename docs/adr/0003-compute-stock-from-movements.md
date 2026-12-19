# Compute stock from movements

The stock of a product is the sum of its movements, calculated on every read, and is not stored anywhere. We chose this over keeping a stock number on the product because the history and the stock can then never disagree, and a small shop records too few movements for the sum to be slow.

An admin can correct the quantity of a receipt or a withdrawal only while it is the latest movement of the product. Changing an older one could make the stock negative at some point in the past, even when the current stock stays positive. Once a later movement exists, the admin records an adjustment to the counted quantity instead.

## Consequences

- Reading the stock of all products gets slower as the history grows. If it becomes a problem, a stored number can be added and filled from the movements.
- Checking the stock and recording the movement happen in one transaction, so that concurrent withdrawals cannot make the stock negative.
- Movements are never deleted, because that would change the stock.
- A corrected movement keeps a record of each change: the old and new quantity, who changed it and when. Otherwise the history would show a quantity under the name of an employee who did not enter it.
