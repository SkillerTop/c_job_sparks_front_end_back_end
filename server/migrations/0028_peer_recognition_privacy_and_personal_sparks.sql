ALTER TABLE app.recognitions
  ADD COLUMN is_anonymous boolean NOT NULL DEFAULT false,
  ADD COLUMN funding_source text NOT NULL DEFAULT 'Allocation'
    CHECK (funding_source IN ('Allocation', 'PersonalWhite')),
  ADD COLUMN reservation_operation_id uuid UNIQUE
    REFERENCES app.spark_operations(id) ON DELETE RESTRICT;

ALTER TABLE app.recognitions
  ADD CONSTRAINT recognitions_personal_reservation_consistent
  CHECK (
    (funding_source = 'Allocation' AND reservation_operation_id IS NULL)
    OR
    (funding_source = 'PersonalWhite' AND reservation_operation_id IS NOT NULL)
  );

COMMENT ON COLUMN app.recognitions.is_anonymous IS
  'Hides the nominator from recipients and public achievement views; approvers and audit retain identity.';

COMMENT ON COLUMN app.recognitions.funding_source IS
  'Allocation uses the quarterly nomination; PersonalWhite transfers the nominator''s own White Sparks.';

COMMENT ON COLUMN app.recognitions.reservation_operation_id IS
  'Committed debit that reserves personal White Sparks until the recognition is approved or released.';
