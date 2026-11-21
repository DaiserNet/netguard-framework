package com.example.frontend.util;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

public class TimeAgo {

    public static String format(String isoTimestamp) {
        if (isoTimestamp == null || isoTimestamp.trim().isEmpty()) {
            return "Reciente";
        }

        try {
            Date date = Date.from(java.time.Instant.parse(isoTimestamp));
            if (date == null) return isoTimestamp;

            long diffMs = System.currentTimeMillis() - date.getTime();
            if (diffMs < 0) diffMs = 0;

            long seconds = diffMs / 1000;
            if (seconds < 60) {
                return "Hace un momento";
            }
            long minutes = seconds / 60;
            if (minutes < 60) {
                return "Hace " + minutes + (minutes == 1 ? " minuto" : " minutos");
            }
            long hours = minutes / 60;
            if (hours < 24) {
                return "Hace " + hours + (hours == 1 ? " hora" : " horas");
            }
            long days = hours / 24;
            if (days < 30) {
                return "Hace " + days + (days == 1 ? " día" : " días");
            }
            return new SimpleDateFormat("dd/MM/yyyy HH:mm", Locale.getDefault()).format(date);
        } catch (Exception e) {
            return isoTimestamp;
        }
    }

    public static String formatFull(String isoTimestamp) {
        if (isoTimestamp == null || isoTimestamp.trim().isEmpty()) {
            return "";
        }
        try {
            Date date = Date.from(java.time.Instant.parse(isoTimestamp));
            if (date != null) {
                return new SimpleDateFormat("dd/MM/yyyy HH:mm", Locale.getDefault()).format(date);
            }
        } catch (Exception ignored) {}
        return isoTimestamp;
    }
}
