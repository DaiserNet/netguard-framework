package com.example.frontend.data.model;

public class ExecutionTimelineStep {
    private ExecutionStatus status;
    private String label;
    private String description;
    private String timestamp;
    private boolean isCurrent;
    private boolean isCompleted;
    private boolean isFailed;

    public ExecutionTimelineStep(ExecutionStatus status, String label, String description,
                                 String timestamp, boolean isCurrent, boolean isCompleted, boolean isFailed) {
        this.status = status;
        this.label = label;
        this.description = description;
        this.timestamp = timestamp;
        this.isCurrent = isCurrent;
        this.isCompleted = isCompleted;
        this.isFailed = isFailed;
    }

    public ExecutionStatus getStatus() { return status; }
    public String getLabel() { return label; }
    public String getDescription() { return description; }
    public String getTimestamp() { return timestamp; }
    public boolean isCurrent() { return isCurrent; }
    public boolean isCompleted() { return isCompleted; }
    public boolean isFailed() { return isFailed; }
}
