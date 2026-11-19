package com.example.frontend.ui.topology;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.util.AttributeSet;
import android.view.GestureDetector;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.View;

import com.example.frontend.data.model.AuditPath;
import com.example.frontend.data.model.LogicalTopology;
import com.example.frontend.data.model.NodeStatus;
import com.example.frontend.data.model.TopologyEdge;
import com.example.frontend.data.model.TopologyKind;
import com.example.frontend.data.model.TopologyNode;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class TopologyGraphView extends View {

    public interface OnElementSelectedListener {
        void onElementSelected(TopologyNode node);
    }

    private LogicalTopology topology;
    private AuditPath auditPath;
    private String selectedNodeId;
    private OnElementSelectedListener listener;

    // View Transformation
    private float scaleFactor = 1.0f;
    private float posX = 0f;
    private float posY = 0f;
    private float lastTouchX;
    private float lastTouchY;
    private int activePointerId = MotionEvent.INVALID_POINTER_ID;

    private ScaleGestureDetector scaleDetector;
    private GestureDetector gestureDetector;

    // Paints
    private Paint segmentPaint;
    private Paint segmentBorderPaint;
    private Paint assetPaint;
    private Paint assetBorderPaint;
    private Paint esp32Paint;
    private Paint esp32BorderPaint;
    private Paint edgePaint;
    private Paint highlightPaint;
    private Paint textPaint;
    private Paint subTextPaint;

    // Layout positions
    private static class NodePosition {
        float x, y, width, height;
        NodePosition(float x, float y, float w, float h) {
            this.x = x; this.y = y; this.width = w; this.height = h;
        }
    }
    private final Map<String, NodePosition> positions = new HashMap<>();

    public TopologyGraphView(Context context) {
        super(context);
        init(context);
    }

    public TopologyGraphView(Context context, AttributeSet attrs) {
        super(context, attrs);
        init(context);
    }

    private void init(Context context) {
        scaleDetector = new ScaleGestureDetector(context, new ScaleListener());
        gestureDetector = new GestureDetector(context, new GestureListener());

        segmentPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        segmentPaint.setStyle(Paint.Style.FILL);
        segmentPaint.setColor(Color.parseColor("#192A3D"));

        segmentBorderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        segmentBorderPaint.setStyle(Paint.Style.STROKE);
        segmentBorderPaint.setColor(Color.parseColor("#415A73"));
        segmentBorderPaint.setStrokeWidth(3f);
        segmentBorderPaint.setPathEffect(new DashPathEffect(new float[]{12f, 12f}, 0));

        assetPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        assetPaint.setStyle(Paint.Style.FILL);
        assetPaint.setColor(Color.parseColor("#3B839B"));

        assetBorderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        assetBorderPaint.setStyle(Paint.Style.STROKE);
        assetBorderPaint.setColor(Color.parseColor("#67DDEB"));
        assetBorderPaint.setStrokeWidth(3f);

        esp32Paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        esp32Paint.setStyle(Paint.Style.FILL);

        esp32BorderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        esp32BorderPaint.setStyle(Paint.Style.STROKE);
        esp32BorderPaint.setStrokeWidth(4f);

        edgePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        edgePaint.setStyle(Paint.Style.STROKE);
        edgePaint.setColor(Color.parseColor("#64748B"));
        edgePaint.setStrokeWidth(3f);

        highlightPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        highlightPaint.setStyle(Paint.Style.STROKE);
        highlightPaint.setColor(Color.parseColor("#67DDEB"));
        highlightPaint.setStrokeWidth(6f);

        textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        textPaint.setColor(Color.parseColor("#EAF1F8"));
        textPaint.setTextSize(26f);
        textPaint.setTextAlign(Paint.Align.CENTER);

        subTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        subTextPaint.setColor(Color.parseColor("#A7B7CA"));
        subTextPaint.setTextSize(20f);
        subTextPaint.setTextAlign(Paint.Align.CENTER);
    }

    public void setTopology(LogicalTopology topology) {
        this.topology = topology;
        calculateLayout();
        fitView();
    }

    public void setAuditPath(AuditPath path) {
        this.auditPath = path;
        invalidate();
    }

    public void setSelectedNodeId(String id) {
        this.selectedNodeId = id;
        invalidate();
    }

    public void setOnElementSelectedListener(OnElementSelectedListener listener) {
        this.listener = listener;
    }

    public void zoomIn() {
        scaleFactor = Math.min(scaleFactor * 1.25f, 4.0f);
        invalidate();
    }

    public void zoomOut() {
        scaleFactor = Math.max(scaleFactor * 0.8f, 0.1f);
        invalidate();
    }

    public void fitView() {
        float right = 0f, bottom = 0f;
        for (NodePosition p : positions.values()) {
            right = Math.max(right, p.x + p.width + 40);
            bottom = Math.max(bottom, p.y + p.height + 40);
        }
        if (getWidth() > 0 && getHeight() > 0 && right > 0 && bottom > 0) {
            scaleFactor = Math.min(getWidth() / right, getHeight() / bottom);
            posX = (getWidth() - right * scaleFactor) / 2;
            posY = (getHeight() - bottom * scaleFactor) / 2;
        }
        invalidate();
    }

    @Override protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w, h, oldw, oldh);
        fitView();
    }

    private void calculateLayout() {
        positions.clear();
        if (topology == null || topology.getNodes() == null) return;

        // Position 3 columns for Segments (DMZ, IT-Office, OT-Production)
        float startX = 60f;
        float startY = 80f;
        float segWidth = 320f;
        float segHeight = 520f;
        float gap = 60f;

        List<TopologyNode> nodes = topology.getNodes();
        int segmentIndex = 0;

        for (TopologyNode node : nodes) {
            if (node.getKind() == TopologyKind.SEGMENT) {
                float sx = startX + segmentIndex * (segWidth + gap);
                int childCount = 0;
                for (TopologyNode child : nodes) if (node.getId().equals(child.getSegmentId())) childCount++;
                positions.put(node.getId(), new NodePosition(sx, startY, segWidth, Math.max(segHeight, 120 + childCount * 160)));
                segmentIndex++;
            }
        }

        // Place children inside segments
        Map<String, Integer> segmentChildCount = new HashMap<>();
        for (TopologyNode node : nodes) {
            if (node.getKind() != TopologyKind.SEGMENT) {
                String parentId = node.getSegmentId();
                NodePosition segPos = parentId != null ? positions.get(parentId) : null;
                if (segPos == null) {
                    segPos = new NodePosition(startX, startY, segWidth, segHeight);
                }

                int count = segmentChildCount.getOrDefault(parentId, 0);
                float itemY = segPos.y + 120f + (count * 160f);
                float itemX = segPos.x + (segPos.width / 2f);

                float size = (node.getKind() == TopologyKind.ESP32) ? 60f : 80f;
                positions.put(node.getId(), new NodePosition(itemX, itemY, size, size));
                segmentChildCount.put(parentId, count + 1);
            }
        }
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (topology == null) return;

        canvas.save();
        canvas.translate(posX, posY);
        canvas.scale(scaleFactor, scaleFactor);

        // 1. Draw Segments first (Containers)
        for (TopologyNode node : topology.getNodes()) {
            if (node.getKind() == TopologyKind.SEGMENT) {
                NodePosition pos = positions.get(node.getId());
                if (pos != null) {
                    RectF rect = new RectF(pos.x, pos.y, pos.x + pos.width, pos.y + pos.height);
                    canvas.drawRoundRect(rect, 24f, 24f, segmentPaint);
                    canvas.drawRoundRect(rect, 24f, 24f, segmentBorderPaint);

                    // Segment Title
                    textPaint.setColor(Color.parseColor("#A7B7CA"));
                    textPaint.setTextSize(26f);
                    textPaint.setFakeBoldText(true);
                    canvas.drawText(node.getLabel(), rect.centerX(), rect.top + 45f, textPaint);

                    if (node.getCidr() != null) {
                        subTextPaint.setColor(Color.parseColor("#64748B"));
                        canvas.drawText(node.getCidr(), rect.centerX(), rect.top + 75f, subTextPaint);
                    }
                }
            }
        }

        // 2. Draw Edges
        if (topology.getEdges() != null) {
            for (TopologyEdge edge : topology.getEdges()) {
                NodePosition srcPos = positions.get(edge.getSource());
                NodePosition tgtPos = positions.get(edge.getTarget());

                if (srcPos != null && tgtPos != null) {
                    float x1 = srcPos.x;
                    float y1 = srcPos.y;
                    float x2 = tgtPos.x;
                    float y2 = tgtPos.y;

                    boolean isHighlighted = isPathEdge(edge);
                    Paint p = isHighlighted ? highlightPaint : edgePaint;
                    canvas.drawLine(x1, y1, x2, y2, p);

                    // Draw Relation label
                    if (edge.getRelation() != null && !edge.getRelation().isEmpty()) {
                        float midX = (x1 + x2) / 2f;
                        float midY = (y1 + y2) / 2f;
                        subTextPaint.setColor(Color.parseColor("#67DDEB"));
                        canvas.drawText(edge.getRelation(), midX, midY - 10f, subTextPaint);
                    }
                }
            }
        }

        // 3. Draw Nodes (ESP32 probes & Assets)
        for (TopologyNode node : topology.getNodes()) {
            if (node.getKind() == TopologyKind.SEGMENT) continue;

            NodePosition pos = positions.get(node.getId());
            if (pos == null) continue;

            boolean isOrigin = auditPath != null && node.getResourceId().equals(auditPath.getOriginNodeId());
            boolean isTarget = auditPath != null && node.getResourceId().equals(auditPath.getTargetAssetId());
            boolean isSelected = node.getId().equals(selectedNodeId);

            if (node.getKind() == TopologyKind.ESP32) {
                // Circle probe
                float radius = pos.width / 2f;
                int color = getStatusColor(node.getStatus());
                esp32Paint.setColor(color);
                canvas.drawCircle(pos.x, pos.y, radius, esp32Paint);

                if (isOrigin || isSelected) {
                    highlightPaint.setColor(Color.parseColor("#67DDEB"));
                    canvas.drawCircle(pos.x, pos.y, radius + 8f, highlightPaint);
                } else {
                    esp32BorderPaint.setColor(Color.parseColor("#2A3B50"));
                    canvas.drawCircle(pos.x, pos.y, radius, esp32BorderPaint);
                }

                // Node Label
                textPaint.setColor(Color.parseColor("#EAF1F8"));
                textPaint.setTextSize(22f);
                textPaint.setFakeBoldText(true);
                canvas.drawText(node.getLabel(), pos.x, pos.y + radius + 30f, textPaint);

                if (node.getIp() != null) {
                    subTextPaint.setColor(Color.parseColor("#A7B7CA"));
                    canvas.drawText(node.getIp(), pos.x, pos.y + radius + 55f, subTextPaint);
                }

            } else {
                // Asset: Rounded Rectangle
                float halfW = pos.width / 2f;
                float halfH = pos.height / 2f;
                RectF rect = new RectF(pos.x - halfW, pos.y - halfH, pos.x + halfW, pos.y + halfH);
                canvas.drawRoundRect(rect, 14f, 14f, assetPaint);

                if (isTarget || isSelected) {
                    highlightPaint.setColor(Color.parseColor("#67DDEB"));
                    canvas.drawRoundRect(rect, 14f, 14f, highlightPaint);
                } else {
                    canvas.drawRoundRect(rect, 14f, 14f, assetBorderPaint);
                }

                // Asset Label
                textPaint.setColor(Color.parseColor("#EAF1F8"));
                textPaint.setTextSize(22f);
                textPaint.setFakeBoldText(false);
                canvas.drawText(node.getLabel(), pos.x, pos.y + halfH + 30f, textPaint);

                if (node.getType() != null) {
                    subTextPaint.setColor(Color.parseColor("#A7B7CA"));
                    canvas.drawText(node.getType(), pos.x, pos.y + halfH + 55f, subTextPaint);
                }
            }
        }

        canvas.restore();
    }

    private boolean isPathEdge(TopologyEdge edge) {
        if (auditPath == null || auditPath.getOriginNodeId() == null || auditPath.getTargetAssetId() == null) return false;
        String origin = null, target = null;
        for (TopologyNode n : topology.getNodes()) {
            if (n.getResourceId().equals(auditPath.getOriginNodeId())) origin = n.getId();
            if (n.getResourceId().equals(auditPath.getTargetAssetId())) target = n.getId();
        }
        if (origin == null || target == null) return false;
        // Resolve one actual path, rather than matching substrings or highlighting every edge.
        java.util.Map<String, String> parents = new java.util.HashMap<>();
        java.util.ArrayDeque<String> queue = new java.util.ArrayDeque<>();
        queue.add(origin); parents.put(origin, origin);
        while (!queue.isEmpty() && !parents.containsKey(target)) {
            String current = queue.remove();
            for (TopologyEdge e : topology.getEdges()) {
                String next = e.getSource().equals(current) ? e.getTarget() : e.getTarget().equals(current) ? e.getSource() : null;
                if (next != null && !parents.containsKey(next)) { parents.put(next, current); queue.add(next); }
            }
        }
        if (!parents.containsKey(target)) return false;
        for (String n = target; !n.equals(origin); n = parents.get(n)) {
            String parent = parents.get(n);
            if ((edge.getSource().equals(n) && edge.getTarget().equals(parent)) ||
                (edge.getTarget().equals(n) && edge.getSource().equals(parent))) return true;
        }
        return false;
    }

    private int getStatusColor(NodeStatus status) {
        if (status == null) return Color.parseColor("#94A3B8");
        switch (status) {
            case ACTIVE: return Color.parseColor("#10B981");
            case EXECUTING: return Color.parseColor("#3B82F6");
            case ERROR: return Color.parseColor("#EF4444");
            default: return Color.parseColor("#94A3B8");
        }
    }

    @Override
    public boolean onTouchEvent(MotionEvent ev) {
        scaleDetector.onTouchEvent(ev);
        gestureDetector.onTouchEvent(ev);

        final int action = ev.getActionMasked();
        switch (action) {
            case MotionEvent.ACTION_DOWN: {
                final int pointerIndex = ev.getActionIndex();
                final float x = ev.getX(pointerIndex);
                final float y = ev.getY(pointerIndex);
                getParent().requestDisallowInterceptTouchEvent(true);
                lastTouchX = x;
                lastTouchY = y;
                activePointerId = ev.getPointerId(0);
                break;
            }
            case MotionEvent.ACTION_MOVE: {
                final int pointerIndex = ev.findPointerIndex(activePointerId);
                if (pointerIndex != -1) {
                    final float x = ev.getX(pointerIndex);
                    final float y = ev.getY(pointerIndex);
                    if (!scaleDetector.isInProgress()) {
                        final float dx = x - lastTouchX;
                        final float dy = y - lastTouchY;
                        posX += dx;
                        posY += dy;
                        invalidate();
                    }
                    lastTouchX = x;
                    lastTouchY = y;
                }
                break;
            }
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL: {
                getParent().requestDisallowInterceptTouchEvent(false);
                activePointerId = MotionEvent.INVALID_POINTER_ID;
                break;
            }
            case MotionEvent.ACTION_POINTER_UP: {
                final int pointerIndex = ev.getActionIndex();
                final int pointerId = ev.getPointerId(pointerIndex);
                if (pointerId == activePointerId) {
                    final int newPointerIndex = pointerIndex == 0 ? 1 : 0;
                    lastTouchX = ev.getX(newPointerIndex);
                    lastTouchY = ev.getY(newPointerIndex);
                    activePointerId = ev.getPointerId(newPointerIndex);
                }
                break;
            }
        }
        return true;
    }

    private class ScaleListener extends ScaleGestureDetector.SimpleOnScaleGestureListener {
        @Override
        public boolean onScale(ScaleGestureDetector detector) {
            scaleFactor *= detector.getScaleFactor();
            scaleFactor = Math.max(0.1f, Math.min(scaleFactor, 4.0f));
            invalidate();
            return true;
        }
    }

    private class GestureListener extends GestureDetector.SimpleOnGestureListener {
        @Override
        public boolean onSingleTapConfirmed(MotionEvent e) {
            // Find clicked node in transformed space
            float tapX = (e.getX() - posX) / scaleFactor;
            float tapY = (e.getY() - posY) / scaleFactor;

            if (topology != null && topology.getNodes() != null) {
                java.util.List<TopologyNode> hitOrder = new java.util.ArrayList<>(topology.getNodes());
                hitOrder.sort(java.util.Comparator.comparingInt(n -> n.getKind() == TopologyKind.SEGMENT ? 1 : 0));
                for (TopologyNode node : hitOrder) {
                    NodePosition pos = positions.get(node.getId());
                    if (pos != null) {
                        float dist = (float) Math.hypot(tapX - pos.x, tapY - pos.y);
                        boolean hit = node.getKind() == TopologyKind.SEGMENT
                            ? tapX >= pos.x && tapX <= pos.x + pos.width && tapY >= pos.y && tapY <= pos.y + pos.height
                            : dist <= Math.max(pos.width / 2, 40);
                        if (hit) {
                            setSelectedNodeId(node.getId());
                            if (listener != null) {
                                listener.onElementSelected(node);
                            }
                            return true;
                        }
                    }
                }
            }
            return super.onSingleTapConfirmed(e);
        }
    }
}
