package com.example.frontend.data.repository;

import com.example.frontend.data.model.AuditDetail;
import com.example.frontend.data.model.AuditExecutionDetail;
import com.example.frontend.data.model.AuditHistoryItem;
import com.example.frontend.data.model.AuditHistoryResponse;
import com.example.frontend.data.model.AuditResultsSummary;
import com.example.frontend.data.model.AuditTestCaseDetail;
import com.example.frontend.data.model.AuthUser;
import com.example.frontend.data.model.Esp32Node;
import com.example.frontend.data.model.EvaluationResult;
import com.example.frontend.data.model.ExecutionStatus;
import com.example.frontend.data.model.ExpectedResult;
import com.example.frontend.data.model.LogicalTopology;
import com.example.frontend.data.model.LoginResponse;
import com.example.frontend.data.model.NodeStatus;
import com.example.frontend.data.model.RealtimeAuditRecord;
import com.example.frontend.data.model.TestCase;
import com.example.frontend.data.model.TestVector;
import com.example.frontend.data.model.TopologyEdge;
import com.example.frontend.data.model.TopologyKind;
import com.example.frontend.data.model.TopologyNode;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

public class MockDataProvider {

    public static AuthUser getMockUser() {
        return new AuthUser("usr-001", "operador-lab");
    }

    public static List<Esp32Node> getMockNodes() {
        List<Esp32Node> nodes = new ArrayList<>();
        nodes.add(new Esp32Node(
                "esp32-01",
                "1.2.4",
                "192.168.10.15",
                "IT-Office",
                NodeStatus.ACTIVE,
                "2026-10-29T18:40:00Z",
                null,
                "2026-10-01T10:00:00Z"
        ));
        nodes.add(new Esp32Node(
                "esp32-02",
                "1.2.4",
                "192.168.20.44",
                "DMZ",
                NodeStatus.ACTIVE,
                "2026-10-29T18:42:00Z",
                null,
                "2026-10-05T12:30:00Z"
        ));
        nodes.add(new Esp32Node(
                "esp32-03",
                "1.2.1",
                "192.168.30.82",
                "OT-Production",
                NodeStatus.EXECUTING,
                "2026-10-29T18:45:00Z",
                null,
                "2026-10-10T08:15:00Z"
        ));
        nodes.add(new Esp32Node(
                "esp32-04",
                "1.1.0",
                "192.168.40.9",
                "Management",
                NodeStatus.INACTIVE,
                "2026-10-28T14:20:00Z",
                "Pérdida de conectividad WiFi",
                "2026-09-15T16:00:00Z"
        ));
        return nodes;
    }

    public static List<TestCase> getMockTestCases() {
        List<TestCase> cases = new ArrayList<>();
        cases.add(new TestCase(
                "tc-101",
                "audit-2026-01",
                "esp32-01",
                "db-server",
                "TCP",
                5432,
                TestVector.CONNECTIVITY,
                ExpectedResult.BLOCKED,
                "2026-10-20T11:00:00Z"
        ));
        cases.add(new TestCase(
                "tc-102",
                "audit-2026-01",
                "esp32-02",
                "api-gateway",
                "HTTP",
                443,
                TestVector.CONNECTIVITY,
                ExpectedResult.ALLOWED,
                "2026-10-20T11:05:00Z"
        ));
        cases.add(new TestCase(
                "tc-103",
                "audit-2026-01",
                "esp32-03",
                "plc-controller",
                "MODBUS",
                502,
                TestVector.RECONNAISSANCE,
                ExpectedResult.BLOCKED,
                "2026-10-22T09:30:00Z"
        ));
        cases.add(new TestCase(
                "tc-104",
                "audit-2026-02",
                "esp32-01",
                "ldap-server",
                "LDAP",
                389,
                TestVector.CONNECTIVITY,
                ExpectedResult.UNREACHABLE,
                "2026-10-25T14:15:00Z"
        ));
        return cases;
    }

    public static LogicalTopology getMockTopology() {
        List<TopologyNode> nodes = new ArrayList<>();
        List<TopologyEdge> edges = new ArrayList<>();

        // Segments
        nodes.add(new TopologyNode("SEGMENT:dmz", "dmz", TopologyKind.SEGMENT, "Segmento DMZ", "VLAN 20", null, null, "DMZ", null, "192.168.20.0/24"));
        nodes.add(new TopologyNode("SEGMENT:it", "it", TopologyKind.SEGMENT, "Segmento IT-Office", "VLAN 10", null, null, "IT-Office", null, "192.168.10.0/24"));
        nodes.add(new TopologyNode("SEGMENT:ot", "ot", TopologyKind.SEGMENT, "Segmento OT-Industrial", "VLAN 30", null, null, "OT-Production", null, "192.168.30.0/24"));

        // ESP32 Nodes
        nodes.add(new TopologyNode("node-esp32-01", "esp32-01", TopologyKind.ESP32, "ESP32-01", "Probe", "SEGMENT:it", NodeStatus.ACTIVE, "IT-Office", "192.168.10.15", null));
        nodes.add(new TopologyNode("node-esp32-02", "esp32-02", TopologyKind.ESP32, "ESP32-02", "Probe", "SEGMENT:dmz", NodeStatus.ACTIVE, "DMZ", "192.168.20.44", null));
        nodes.add(new TopologyNode("node-esp32-03", "esp32-03", TopologyKind.ESP32, "ESP32-03", "Probe", "SEGMENT:ot", NodeStatus.EXECUTING, "OT-Production", "192.168.30.82", null));

        // Assets
        nodes.add(new TopologyNode("asset-api-gateway", "api-gateway", TopologyKind.ASSET, "API Gateway", "Gateway", "SEGMENT:dmz", null, "DMZ", "192.168.20.1", null));
        nodes.add(new TopologyNode("asset-db-server", "db-server", TopologyKind.ASSET, "Database Server", "Server", "SEGMENT:it", null, "IT-Office", "192.168.10.50", null));
        nodes.add(new TopologyNode("asset-plc-controller", "plc-controller", TopologyKind.ASSET, "PLC Controller", "Industrial PLC", "SEGMENT:ot", null, "OT-Production", "192.168.30.10", null));

        // Edges
        edges.add(new TopologyEdge("e1", "node-esp32-01", "asset-db-server", "LAN"));
        edges.add(new TopologyEdge("e2", "node-esp32-02", "asset-api-gateway", "DMZ-Link"));
        edges.add(new TopologyEdge("e3", "node-esp32-03", "asset-plc-controller", "SCADA-Bus"));
        edges.add(new TopologyEdge("e4", "SEGMENT:it", "SEGMENT:dmz", "Firewall Filtered"));
        edges.add(new TopologyEdge("e5", "SEGMENT:dmz", "SEGMENT:ot", "Air-Gap Isolated"));

        return new LogicalTopology(nodes, edges);
    }

    public static List<RealtimeAuditRecord> getMockRealtimeRecords() {
        List<RealtimeAuditRecord> records = new ArrayList<>();
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        sdf.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
        long now = System.currentTimeMillis();

        records.add(new RealtimeAuditRecord(
                "exec-" + (1000 + (int)(Math.random() * 9000)),
                "audit-2026-01",
                "tc-101",
                "esp32-01",
                "esp32-01",
                "db-server",
                ExpectedResult.BLOCKED,
                ExpectedResult.BLOCKED,
                ExecutionStatus.COMPLETED,
                EvaluationResult.PASS,
                sdf.format(new Date(now - 120000))
        ));

        records.add(new RealtimeAuditRecord(
                "exec-" + (1000 + (int)(Math.random() * 9000)),
                "audit-2026-01",
                "tc-102",
                "esp32-02",
                "esp32-02",
                "api-gateway",
                ExpectedResult.ALLOWED,
                ExpectedResult.ALLOWED,
                ExecutionStatus.COMPLETED,
                EvaluationResult.PASS,
                sdf.format(new Date(now - 360000))
        ));

        records.add(new RealtimeAuditRecord(
                "exec-" + (1000 + (int)(Math.random() * 9000)),
                "audit-2026-01",
                "tc-103",
                "esp32-03",
                "esp32-03",
                "plc-controller",
                ExpectedResult.BLOCKED,
                ExpectedResult.ALLOWED,
                ExecutionStatus.COMPLETED,
                EvaluationResult.FAIL,
                sdf.format(new Date(now - 600000))
        ));

        return records;
    }

    public static AuditHistoryResponse getMockAuditHistory() {
        List<AuditHistoryItem> items = new ArrayList<>();
        items.add(new AuditHistoryItem(
                "audit-2026-01",
                "2026-10-25T16:30:00Z",
                Arrays.asList("esp32-01", "esp32-02", "esp32-03"),
                12,
                12,
                new AuditResultsSummary(10, 1, 1)
        ));
        items.add(new AuditHistoryItem(
                "audit-2026-02",
                "2026-10-28T11:15:00Z",
                Arrays.asList("esp32-01", "esp32-02"),
                8,
                8,
                new AuditResultsSummary(7, 1, 0)
        ));
        items.add(new AuditHistoryItem(
                "audit-2026-03",
                "2026-10-29T14:00:00Z",
                Arrays.asList("esp32-01", "esp32-03", "esp32-04"),
                15,
                14,
                new AuditResultsSummary(12, 2, 0)
        ));

        return new AuditHistoryResponse(items, items.size(), 1, 20);
    }
}
