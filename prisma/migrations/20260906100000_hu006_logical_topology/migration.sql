CREATE TABLE "network_segments" (
  "id" VARCHAR(100) PRIMARY KEY, "name" VARCHAR(100) NOT NULL UNIQUE,
  "cidr" VARCHAR(50), "type" VARCHAR(50)
);
CREATE TABLE "network_assets" (
  "id" VARCHAR(100) PRIMARY KEY, "name" VARCHAR(100) NOT NULL, "type" VARCHAR(50) NOT NULL,
  "ip" INET, "segment_id" VARCHAR(100) NOT NULL REFERENCES "network_segments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "uq_network_asset_segment_name" UNIQUE ("segment_id", "name")
);
CREATE TABLE "topology_edges" (
  "id" UUID PRIMARY KEY,
  "source_segment_id" VARCHAR(100) REFERENCES "network_segments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "source_asset_id" VARCHAR(100) REFERENCES "network_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "source_node_id" VARCHAR(50) REFERENCES "esp32_nodes"("node_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "target_segment_id" VARCHAR(100) REFERENCES "network_segments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "target_asset_id" VARCHAR(100) REFERENCES "network_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "target_node_id" VARCHAR(50) REFERENCES "esp32_nodes"("node_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "relation" VARCHAR(50) NOT NULL,
  CONSTRAINT "ck_topology_source" CHECK (num_nonnulls(source_segment_id, source_asset_id, source_node_id) = 1),
  CONSTRAINT "ck_topology_target" CHECK (num_nonnulls(target_segment_id, target_asset_id, target_node_id) = 1),
  CONSTRAINT "ck_topology_no_self_edge" CHECK (
    ROW(source_segment_id, source_asset_id, source_node_id) IS DISTINCT FROM ROW(target_segment_id, target_asset_id, target_node_id))
);
-- Empty strings are not valid IDs through the application. Coalesce preserves endpoint kinds.
CREATE UNIQUE INDEX "uq_topology_edge" ON "topology_edges" (
  COALESCE(source_segment_id, ''), COALESCE(source_asset_id, ''), COALESCE(source_node_id, ''),
  COALESCE(target_segment_id, ''), COALESCE(target_asset_id, ''), COALESCE(target_node_id, ''), relation
);
