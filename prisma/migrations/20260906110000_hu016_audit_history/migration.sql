-- HU-016: supports existence checks by persisted evaluation and case relation.
CREATE INDEX "idx_test_executions_evaluation_case" ON "test_executions"("evaluation", "test_case_id");
