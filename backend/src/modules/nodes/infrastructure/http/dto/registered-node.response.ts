export interface RegisteredNodeResponse {
  readonly node_id: string;
  readonly firmware_version: string;
  readonly ip: string;
  readonly logical_segment: string;
  readonly registered_at: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly status?: string;
  readonly last_activity_at?: string;
  readonly error_reason?: string | null;
}
