package com.example.frontend;

import com.example.frontend.data.model.InfrastructureDraft;
import org.junit.Test;
import static org.junit.Assert.*;

public class InfrastructureDraftTest {
    private static final String CONFIG = "{\"host\":\"srv-01\",\"dirIp\":\"192.168.10.20\",\"mask\":\"255.255.255.0\",\"gateway\":\"192.168.10.1\",\"ports\":[80,443],\"extra\":{\"enabled\":true}}";
    private InfrastructureDraft draft(String json) { return InfrastructureDraft.create(" Lab ", " Web ", "Servidor", " REGISTER_INFRA ", json); }
    @Test public void preservesContractAndNestedProperties() {
        InfrastructureDraft d = draft(CONFIG);
        assertEquals("Lab", d.infrastructure);
        assertEquals("Web", d.payload().get("alias").getAsString());
        assertEquals("REGISTER_INFRA", d.payload().get("idAccion").getAsString());
        assertEquals(3, d.payload().size());
        assertEquals(2, d.payload().getAsJsonObject("config").getAsJsonArray("ports").size());
        assertEquals("Servidor", d.payload().getAsJsonObject("config").get("tipoNodo").getAsString());
        assertTrue(d.payload().getAsJsonObject("config").getAsJsonObject("extra").get("enabled").getAsBoolean());
    }
    @Test public void acceptsHostType() { assertEquals("Host", InfrastructureDraft.create("Lab", "PC", "Host", "register", CONFIG).nodeType); }
    @Test(expected=IllegalArgumentException.class) public void rejectsEmptyName() { InfrastructureDraft.create(" ", "PC", "Host", "a", CONFIG); }
    @Test(expected=IllegalArgumentException.class) public void rejectsEmptyAlias() { InfrastructureDraft.create("Lab", " ", "Host", "a", CONFIG); }
    @Test(expected=IllegalArgumentException.class) public void rejectsEmptyAction() { InfrastructureDraft.create("Lab", "PC", "Host", " ", CONFIG); }
    @Test(expected=IllegalArgumentException.class) public void rejectsWrongType() { InfrastructureDraft.create("Lab", "PC", "Router", "a", CONFIG); }
    @Test(expected=IllegalArgumentException.class) public void rejectsBrokenJson() { draft("{broken}"); }
    @Test(expected=IllegalArgumentException.class) public void rejectsArray() { draft("[]"); }
    @Test(expected=IllegalArgumentException.class) public void rejectsTrailingText() { draft(CONFIG + " text"); }
    @Test(expected=IllegalArgumentException.class) public void rejectsMissingHost() { draft("{\"dirIp\":\"192.168.1.1\"}"); }
    @Test(expected=IllegalArgumentException.class) public void rejectsOutOfRangeIp() { draft(CONFIG.replace("192.168.10.20", "999.168.10.20")); }
    @Test(expected=IllegalArgumentException.class) public void rejectsNoncontiguousMask() { draft(CONFIG.replace("255.255.255.0", "255.0.255.0")); }
    @Test public void payloadDoesNotMutateConfig() { InfrastructureDraft d=draft(CONFIG); d.payload(); assertFalse(d.config.has("tipoNodo")); }
}
