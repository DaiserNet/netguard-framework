package com.example.frontend.ui.edge;

import android.net.Uri;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
import android.text.*;
import androidx.annotation.*;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.fragment.app.Fragment;
import androidx.lifecycle.ViewModelProvider;
import com.example.frontend.databinding.FragmentEdgeBinding;
import com.example.frontend.data.edge.EdgeContracts;
import com.example.frontend.data.edge.LiveEdgeContracts;
import com.google.gson.*;
import java.util.*;
import java.util.function.Consumer;

public class EdgeFragment extends Fragment {
    private FragmentEdgeBinding b;
    private EdgeViewModel vm;
    private boolean updating;
    private String search="",type="ALL",verdict="ALL",exportJson="";
    private final ActivityResultLauncher<String> savePcap=registerForActivityResult(new ActivityResultContracts.CreateDocument("application/vnd.tcpdump.pcap"),uri->{if(vm!=null)vm.saveDownload(uri);});
    private final ActivityResultLauncher<String> saveRegistration=registerForActivityResult(new ActivityResultContracts.CreateDocument("application/json"),uri->{if(uri!=null&&vm!=null)vm.saveJson(uri,exportJson);});
    @Nullable @Override public View onCreateView(@NonNull LayoutInflater inflater,@Nullable ViewGroup container,@Nullable Bundle state){b=FragmentEdgeBinding.inflate(inflater,container,false);return b.getRoot();}
    @Override public void onViewCreated(@NonNull View view,@Nullable Bundle state) {
        vm=new ViewModelProvider(this).get(EdgeViewModel.class);
        if(state!=null)exportJson=state.getString("exportJson","");
        fill();
        bind(b.etEdgeAudit,vm.draft,"auditId");bind(b.etEdgePorts,vm.draft,"ports");bind(b.etEdgeQuery,vm.draft,"query");bind(b.etEdgeAnswers,vm.draft,"answers");bind(b.etEdgeHostname,vm.draft,"hostname");
        b.etEdgeDuration.addTextChangedListener(watcher(value->{try{vm.draft.addProperty("durationMs",Integer.parseInt(value));}catch(Exception ignored){vm.draft.addProperty("durationMs",0);}}));
        bind(b.etEdgeRegisterId,vm.registration,"nodeId");bind(b.etEdgeRegisterIp,vm.registration,"ipAddress");bind(b.etEdgeRegisterSegment,vm.registration,"logicalSegment");bind(b.etEdgeRegisterFirmware,vm.registration,"firmwareVersion");bind(b.etEdgeRegisterAgent,vm.registration,"architecture");
        bind(b.etEdgeInterface,vm.draft,"interface");bind(b.etEdgeFilter,vm.draft,"pcapFilter");
        b.etEdgeCaptureSeconds.addTextChangedListener(watcher(value->number("captureSeconds",value)));
        b.etEdgeMaxPackets.addTextChangedListener(watcher(value->number("maxPackets",value)));
        b.etEdgeSnaplen.addTextChangedListener(watcher(value->number("snaplen",value)));
        b.etEdgeSearch.addTextChangedListener(watcher(value->{search=value.toLowerCase(Locale.ROOT);render();}));
        b.btnEdgeRefresh.setOnClickListener(v->vm.load());b.btnEdgeConnect.setOnClickListener(v->vm.connect());b.btnEdgeHistory.setOnClickListener(v->vm.history());b.btnEdgeDispatch.setOnClickListener(v->vm.dispatch());b.btnEdgeRegister.setOnClickListener(v->vm.register());
        b.btnEdgeRegistration.setOnClickListener(v->b.layoutEdgeRegistration.setVisibility(b.layoutEdgeRegistration.getVisibility()==View.VISIBLE?View.GONE:View.VISIBLE));
        b.layoutEdgeRegistration.setVisibility(View.GONE);
        b.btnEdgeCapabilities.setOnClickListener(v->{String[] values=EdgeContracts.VECTORS.toArray(new String[0]);boolean[] selected=new boolean[values.length];for(int i=0;i<values.length;i++)selected[i]=EdgeContracts.contains(EdgeContracts.array(vm.registration,"capabilities"),values[i]);
            new androidx.appcompat.app.AlertDialog.Builder(requireContext()).setTitle("Capacidades implementadas").setMultiChoiceItems(values,selected,(dialog,which,checked)->selected[which]=checked).setNegativeButton("Cancelar",null).setPositiveButton("Guardar",(dialog,which)->{JsonArray caps=new JsonArray();for(int i=0;i<values.length;i++)if(selected[i])caps.add(values[i]);vm.registration.add("capabilities",caps);render();}).show();});
        b.btnEdgeExportRegistration.setOnClickListener(v->{try{exportJson=vm.exportRegistration();saveRegistration.launch("registro-edge.json");}catch(Exception e){vm.error=e.getMessage();render();}});
        b.cbEdgeHeartbeat.setOnCheckedChangeListener((v,checked)->vm.demoHeartbeats=checked);
        b.cbEdgeCertificate.setOnCheckedChangeListener((v,checked)->{if(!updating)vm.draft.addProperty("certificateVerified",checked);});
        vm.changed.observe(getViewLifecycleOwner(),ignored->render());
        vm.downloadReady.observe(getViewLifecycleOwner(),name->{if(name!=null){vm.downloadReady.setValue(null);savePcap.launch(name);}});
    }
    private TextWatcher watcher(Consumer<String> action){return new TextWatcher(){public void beforeTextChanged(CharSequence s,int a,int c,int f){}public void onTextChanged(CharSequence s,int a,int before,int count){if(!updating)action.accept(s.toString());}public void afterTextChanged(Editable e){}};}
    private void number(String key,String value){try{vm.draft.addProperty(key,Integer.parseInt(value));}catch(Exception ignored){vm.draft.addProperty(key,0);}}
    private void bind(EditText field,JsonObject data,String key){field.addTextChangedListener(watcher(value->data.addProperty(key,value)));}
    private void fill(){updating=true;b.etEdgeAudit.setText(EdgeContracts.text(vm.draft,"auditId"));b.etEdgeRegisterId.setText(EdgeContracts.text(vm.registration,"nodeId"));b.etEdgeRegisterIp.setText(EdgeContracts.text(vm.registration,"ipAddress"));b.etEdgeRegisterSegment.setText(EdgeContracts.text(vm.registration,"logicalSegment"));b.etEdgeRegisterFirmware.setText(EdgeContracts.text(vm.registration,"firmwareVersion"));b.etEdgeRegisterAgent.setText(EdgeContracts.text(vm.registration,"architecture"));fillScenario();updating=false;}
    private void fillScenario(){if(b==null)return;boolean previous=updating;updating=true;b.etEdgePorts.setText(EdgeContracts.text(vm.draft,"ports"));b.etEdgeDuration.setText(EdgeContracts.text(vm.draft,"durationMs"));b.etEdgeQuery.setText(EdgeContracts.text(vm.draft,"query"));b.etEdgeAnswers.setText(EdgeContracts.text(vm.draft,"answers"));b.etEdgeHostname.setText(EdgeContracts.text(vm.draft,"hostname"));b.cbEdgeCertificate.setChecked(EdgeContracts.bool(vm.draft,"certificateVerified"));updating=previous;}
    private void spinner(Spinner view,List<String> keys,List<String> labels,String selected,Consumer<String> change){
        String fingerprint=keys.toString()+labels.toString();
        boolean dataChanged=!fingerprint.equals(view.getTag());
        if(dataChanged){view.setOnItemSelectedListener(null);view.setTag(fingerprint);view.setAdapter(new ArrayAdapter<>(requireContext(),android.R.layout.simple_spinner_dropdown_item,labels));}
        int index=keys.indexOf(selected);if(index<0)index=0;
        if((dataChanged||!selected.equals(view.getTag(com.example.frontend.R.id.edge_spinner_selection)))&&view.getSelectedItemPosition()!=index)view.setSelection(index);
        view.setTag(com.example.frontend.R.id.edge_spinner_selection,selected);
        view.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){public void onNothingSelected(AdapterView<?> p){}public void onItemSelected(AdapterView<?> p,View v,int position,long id){if(position>=0&&position<keys.size()&&!keys.get(position).equals(selected))change.accept(keys.get(position));}});
    }
    private void options(Spinner view,List<String> values,String selected,Consumer<String> callback){spinner(view,values,values,selected,callback);}
    private void chooseVector(String vector){vm.draft.addProperty("vector",vector);if(!vm.demo){vm.draft.addProperty("ports",vector.equals("TLS_CHECK")?"443":vector.equals("DNS_CHECK")?"53":"80");vm.draft.addProperty("durationMs",vector.equals("PCAP")?10000:vector.equals("DNS_CHECK")?3000:vector.equals("LIMITED_RECON")?15000:5000);fillScenario();}if(vm.demo)for(JsonObject scenario:vm.scenarios)if(EdgeContracts.text(scenario.getAsJsonObject("execution"),"vector").equals(vector)){vm.useScenario(EdgeContracts.text(scenario,"key"));fillScenario();break;}render();}
    private void render(){if(b==null)return;updating=true;
        b.tvEdgeMode.setText((vm.demo?"DEMOSTRACIÓN LOCAL":vm.manifest==null?"CONECTANDO":"SERVIDOR CONECTADO")+" · "+(vm.demo?"Ejemplos locales":LiveEdgeContracts.VERSION));
        b.tvEdgeNotice.setText(vm.demo?"Ejemplos locales; no se publican comandos ni se registran nodos en servidor.":"Datos del servidor configurado. La disponibilidad, permisos y evaluación los determina el backend.");
        b.tvEdgeFeedback.setText(vm.message);b.tvEdgeError.setText(vm.error);b.tvEdgeError.setTextColor(android.graphics.Color.parseColor("#FDA4AF"));
        b.btnEdgeConnect.setVisibility(vm.demo?View.GONE:View.VISIBLE);b.cbEdgeHeartbeat.setVisibility(vm.demo?View.VISIBLE:View.GONE);b.layoutEdgeScenario.setVisibility(vm.demo?View.VISIBLE:View.GONE);
        b.btnEdgeConnect.setEnabled(!vm.busy);b.btnEdgeRefresh.setEnabled(!vm.busy);b.btnEdgeRegister.setEnabled(vm.manifest!=null&&!vm.busy);b.btnEdgeHistory.setEnabled(vm.manifest!=null&&!vm.demo&&!vm.busy);b.btnEdgeDispatch.setEnabled(vm.manifest!=null&&!vm.busy);b.btnEdgeDispatch.setText(vm.busy?"Procesando…":vm.demo?"Simular ejecución":"Crear caso y solicitar ejecución");b.btnEdgeRegister.setText(vm.demo?"Guardar en demostración":"Registrar en servidor");
        spinner(b.spEdgeType,Arrays.asList("ALL","ORANGE_PI","ESP32"),Arrays.asList("Todos","Orange Pi","ESP32"),type,value->{type=value;render();});spinner(b.spEdgeVerdict,Arrays.asList("ALL","PASS","FAIL","ERROR"),Arrays.asList("Todos","PASS","FAIL","ERROR"),verdict,value->{verdict=value;render();});
        options(b.spEdgeRegisterType,Arrays.asList("ORANGE_PI","ESP32"),EdgeContracts.text(vm.registration,"deviceType"),value->vm.registration.addProperty("deviceType",value));
        b.tvEdgeCapabilities.setText("Capacidades: "+capabilities(vm.registration));
        List<String> nodeIds=new ArrayList<>(Collections.singletonList("")),nodeLabels=new ArrayList<>(Collections.singletonList("Selecciona una sonda"));
        b.layoutEdgeNodes.removeAllViews();for(JsonObject node:vm.nodes){String id=EdgeContracts.text(node,"nodeId"),state=vm.demo?EdgeContracts.availability(node,System.currentTimeMillis()):EdgeContracts.text(node,"status");nodeIds.add(id);nodeLabels.add(id+" · "+EdgeContracts.text(node,"deviceType"));
            if((type.equals("ALL")||type.equals(EdgeContracts.text(node,"deviceType")))&&(id+" "+EdgeContracts.text(node,"ipAddress")+" "+EdgeContracts.text(node,"logicalSegment")).toLowerCase(Locale.ROOT).contains(search)){
                TextView card=paragraph(id+" · "+EdgeContracts.text(node,"deviceType")+"\n"+EdgeContracts.text(node,"ipAddress")+" · "+EdgeContracts.text(node,"logicalSegment")+"\n"+state+" · Última señal: "+localTime(EdgeContracts.text(node,"lastActivityAt"))+"\nFirmware: "+EdgeContracts.text(node,"firmwareVersion")+" · Arquitectura: "+EdgeContracts.text(node,"architecture")+"\nCapacidades: "+capabilities(node));card.setBackgroundResource(com.example.frontend.R.drawable.bg_card_soft);int pad=(int)(12*getResources().getDisplayMetrics().density);card.setPadding(pad,pad,pad,pad);LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(-1,-2);params.bottomMargin=pad;card.setLayoutParams(params);b.layoutEdgeNodes.addView(card);
            }
        }
        if(b.layoutEdgeNodes.getChildCount()==0)b.layoutEdgeNodes.addView(paragraph("No hay sondas que coincidan."));
        spinner(b.spEdgeNode,nodeIds,nodeLabels,EdgeContracts.text(vm.draft,"nodeId"),value->{vm.draft.addProperty("nodeId",value);render();});
        List<String> targetIds=new ArrayList<>(Collections.singletonList("")),targetLabels=new ArrayList<>(Collections.singletonList("Selecciona un activo registrado"));JsonObject target=null;
        if(vm.manifest!=null)for(JsonElement value:EdgeContracts.array(vm.manifest,"targets")){JsonObject t=value.getAsJsonObject();targetIds.add(EdgeContracts.text(t,"targetId"));targetLabels.add(EdgeContracts.text(t,"label")+" · "+EdgeContracts.text(t,"ipAddress"));if(EdgeContracts.text(t,"targetId").equals(EdgeContracts.text(vm.draft,"targetId")))target=t;}
        spinner(b.spEdgeTarget,targetIds,targetLabels,EdgeContracts.text(vm.draft,"targetId"),value->{vm.draft.addProperty("targetId",value);render();});
        JsonObject selectedNode=null;for(JsonObject node:vm.nodes)if(EdgeContracts.text(node,"nodeId").equals(EdgeContracts.text(vm.draft,"nodeId")))selectedNode=node;
        List<String> vectors=new ArrayList<>();if(selectedNode!=null&&target!=null&&vm.manifest!=null)for(String v:EdgeContracts.VECTORS)if(vm.demo?(EdgeContracts.contains(EdgeContracts.array(selectedNode,"capabilities"),v)&&EdgeContracts.contains(EdgeContracts.array(target,"vectors"),v)&&EdgeContracts.contains(EdgeContracts.array(vm.manifest,"vectors"),v)):LiveEdgeContracts.supports(selectedNode,v))vectors.add(v);
        if(vectors.isEmpty())vectors.add("");
        if(!vectors.contains(EdgeContracts.text(vm.draft,"vector"))){vm.draft.addProperty("vector",vectors.get(0));if(vm.demo)for(JsonObject s:vm.scenarios)if(EdgeContracts.text(s.getAsJsonObject("execution"),"vector").equals(vectors.get(0))){vm.useScenario(EdgeContracts.text(s,"key"));fillScenario();break;}}
        options(b.spEdgeVector,vectors,EdgeContracts.text(vm.draft,"vector"),this::chooseVector);
        if(target!=null){vm.draft.addProperty("dnsServer",EdgeContracts.text(target,"ipAddress"));b.etEdgeDnsServer.setText(EdgeContracts.text(target,"ipAddress"));}b.etEdgeDnsServer.setEnabled(false);
        String vector=EdgeContracts.text(vm.draft,"vector");b.layoutEdgeDns.setVisibility(vector.equals("DNS_CHECK")?View.VISIBLE:View.GONE);b.layoutEdgeTls.setVisibility(vector.equals("TLS_CHECK")?View.VISIBLE:View.GONE);b.layoutEdgeAccess.setVisibility((!vm.demo||Arrays.asList("TCP_CONNECT","TCP_PORT_CHECK","LIMITED_RECON").contains(vector))?View.VISIBLE:View.GONE);
        options(b.spEdgeAccess,Arrays.asList("ALLOWED","BLOCKED","UNREACHABLE"),EdgeContracts.text(vm.draft,"access"),value->vm.draft.addProperty("access",value));options(b.spEdgeRcode,Arrays.asList("NOERROR","NXDOMAIN","SERVFAIL","REFUSED"),EdgeContracts.text(vm.draft,"rcode"),value->vm.draft.addProperty("rcode",value));options(b.spEdgeTlsVersion,Arrays.asList("TLSv1.2","TLSv1.3"),EdgeContracts.text(vm.draft,"minTlsVersion"),value->vm.draft.addProperty("minTlsVersion",value));
        for(View field:Arrays.asList(b.tvEdgeRcodeLabel,b.spEdgeRcode,b.tvEdgeAnswersLabel,b.etEdgeAnswers,b.tvEdgeTlsMinLabel,b.spEdgeTlsVersion))field.setVisibility(vm.demo?View.VISIBLE:View.GONE);
        b.tvEdgeRecordTypeLabel.setVisibility(vm.demo?View.GONE:View.VISIBLE);b.spEdgeRecordType.setVisibility(vm.demo?View.GONE:View.VISIBLE);
        options(b.spEdgeRecordType,Arrays.asList("A","AAAA","CNAME","TXT","MX","PTR"),EdgeContracts.text(vm.draft,"recordType"),value->vm.draft.addProperty("recordType",value));
        b.cbEdgeCertificate.setText(vm.demo?"Se espera certificado verificado":"Verificar certificado TLS");
        b.layoutEdgePcap.setVisibility(!vm.demo&&vector.equals("PCAP")?View.VISIBLE:View.GONE);
        b.etEdgePorts.setVisibility(!vm.demo&&Arrays.asList("DNS_CHECK","PCAP").contains(vector)?View.GONE:View.VISIBLE);
        b.tvEdgePortsLabel.setVisibility(b.etEdgePorts.getVisibility());
        List<String> scenarioIds=new ArrayList<>(),labels=new ArrayList<>();for(JsonObject s:vm.scenarios)if(EdgeContracts.text(s.getAsJsonObject("execution"),"vector").equals(vector)){scenarioIds.add(EdgeContracts.text(s,"key"));labels.add(EdgeContracts.text(s,"label"));}if(scenarioIds.isEmpty()){scenarioIds.add("");labels.add("Sin escenario compatible");}
        spinner(b.spEdgeScenario,scenarioIds,labels,vm.scenarioKey,value->{vm.useScenario(value);fillScenario();render();});
        for(View v:Arrays.asList(b.etEdgePorts,b.etEdgeQuery,b.etEdgeAnswers,b.etEdgeHostname,b.spEdgeAccess,b.spEdgeRcode,b.spEdgeTlsVersion,b.cbEdgeCertificate))v.setEnabled(!vm.demo);
        b.layoutEdgeHistory.removeAllViews();for(JsonObject e:vm.executions){String evaluation=EdgeContracts.text(e,"verdict");if((!verdict.equals("ALL")&&!verdict.equals(evaluation))||!(EdgeContracts.text(e,"auditId")+" "+EdgeContracts.text(e,"nodeId")+" "+EdgeContracts.text(e,"vector")+" "+EdgeContracts.text(e,"executionId")).toLowerCase(Locale.ROOT).contains(search))continue;
            Button row=actionButton();row.setAllCaps(false);row.setText(EdgeContracts.text(e,"auditId")+" · "+EdgeContracts.text(e,"vector")+"\n"+EdgeContracts.text(e,"nodeId")+" · "+EdgeContracts.text(e,"status")+" · "+(evaluation.isEmpty()?"Sin evaluar":evaluation));row.setOnClickListener(v->{vm.inspect(EdgeContracts.text(e,"executionId"));render();});b.layoutEdgeHistory.addView(row);}
        if(b.layoutEdgeHistory.getChildCount()==0)b.layoutEdgeHistory.addView(paragraph("No hay ejecuciones que coincidan."));renderDetails();updating=false;
    }
    private Button actionButton(){
        com.google.android.material.button.MaterialButton button=new com.google.android.material.button.MaterialButton(requireContext());
        button.setBackgroundTintList(android.content.res.ColorStateList.valueOf(getResources().getColor(com.example.frontend.R.color.ng_soft,requireContext().getTheme())));
        button.setTextColor(getResources().getColor(com.example.frontend.R.color.ng_text,requireContext().getTheme()));button.setTextSize(12);button.setMinHeight((int)(48*getResources().getDisplayMetrics().density));button.setStrokeColor(android.content.res.ColorStateList.valueOf(getResources().getColor(com.example.frontend.R.color.ng_line,requireContext().getTheme())));button.setStrokeWidth((int)getResources().getDisplayMetrics().density);button.setCornerRadius((int)(8*getResources().getDisplayMetrics().density));return button;
    }
    private String capabilities(JsonObject node){List<String> values=new ArrayList<>();for(JsonElement value:EdgeContracts.array(node,"capabilities"))values.add(value.getAsString());return values.isEmpty()?"Sin capacidades Edge declaradas":String.join(", ",values);}
    private String localTime(String raw){try{return java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss").withZone(java.time.ZoneId.systemDefault()).format(java.time.Instant.parse(raw));}catch(Exception ignored){return "No disponible";}}
    private TextView paragraph(String text){TextView view=new TextView(requireContext());view.setText(text);view.setTextColor(android.graphics.Color.parseColor("#EAF1F8"));view.setTextSize(13);view.setTextIsSelectable(true);int pad=(int)(8*getResources().getDisplayMetrics().density);view.setPadding(0,pad,0,pad);view.setLineSpacing(3*getResources().getDisplayMetrics().density,1);return view;}
    private void renderDetails(){b.layoutEdgeDetails.removeAllViews();JsonObject e=vm.selected();if(e==null){b.layoutEdgeDetails.addView(paragraph("Selecciona una ejecución para consultar sus observaciones y evidencias."));return;}
        b.layoutEdgeDetails.addView(paragraph("SENT → RECEIVED → RUNNING → COMPLETED / ERROR\nEstado confirmado: "+EdgeContracts.text(e,"status")+" · "+EdgeContracts.text(e,"verdict")+"\nEjecución: "+EdgeContracts.text(e,"executionId")+"\nComando: "+EdgeContracts.text(e,"commandId")+"\nPrueba: "+EdgeContracts.text(e,"testId")+"\nAuditoría: "+EdgeContracts.text(e,"auditId")+"\nSonda: "+EdgeContracts.text(e,"nodeId")+(vm.demo?"\nSecuencia de demostración: "+EdgeContracts.text(e,"sequence"):"\nEstado persistido en el servidor")));
        Gson gson=new GsonBuilder().setPrettyPrinting().create();b.layoutEdgeDetails.addView(paragraph("Expectativa declarada:\n"+gson.toJson(e.get("expectation"))));
        if(!EdgeContracts.text(e,"technicalError").isEmpty())b.layoutEdgeDetails.addView(paragraph("Error técnico: "+EdgeContracts.text(e,"technicalError")));
        if(!vm.demo&&!EdgeContracts.text(e,"forensicNote").isEmpty())b.layoutEdgeDetails.addView(paragraph(EdgeContracts.text(e,"forensicNote")));
        for(JsonElement item:EdgeContracts.array(e,"observations")){JsonObject o=item.getAsJsonObject();b.layoutEdgeDetails.addView(paragraph("Puerto "+EdgeContracts.text(o,"port")+" · "+(vm.demo?EdgeContracts.text(o,"diagnostic"):EdgeContracts.text(o,"status"))+" · "+EdgeContracts.text(o,"durationMs")+" ms\nCorroboración independiente: "+(EdgeContracts.bool(o,"firewallCorroborated")?"Reportada por servidor":"No reportada")+"\n"+EdgeContracts.text(o,"detail")));}
        b.layoutEdgeDetails.addView(paragraph("RST y timeout no demuestran por sí solos bloqueo de firewall. NXDOMAIN o un certificado inválido dependen de la expectativa del caso. La evaluación mostrada procede del servidor o del escenario de demostración."));
        if(e.has("dns"))b.layoutEdgeDetails.addView(paragraph("Observación DNS:\n"+gson.toJson(e.get("dns"))));if(e.has("tls"))b.layoutEdgeDetails.addView(paragraph("Observación TLS:\n"+gson.toJson(e.get("tls"))));
        if(EdgeContracts.array(e,"evidence").isEmpty())b.layoutEdgeDetails.addView(paragraph("Sin archivos PCAP asociados. No se generan evidencias para completar la vista."));
        for(JsonElement item:EdgeContracts.array(e,"evidence")){JsonObject p=item.getAsJsonObject();b.layoutEdgeDetails.addView(paragraph("PCAP "+EdgeContracts.text(p,"evidenceId")+" · "+EdgeContracts.text(p,"status")+"\n"+EdgeContracts.text(p,"sizeBytes")+" bytes\nSHA-256: "+EdgeContracts.text(p,"sha256")));Button download=actionButton();download.setAllCaps(false);download.setText(vm.demo?"Guardar PCAP vacío de ejemplo":"Verificar y guardar PCAP");download.setEnabled(!vm.busy&&vm.manifest!=null&&EdgeContracts.bool(vm.manifest,"pcapDownload")&&EdgeContracts.text(p,"status").equals("VERIFIED"));download.setOnClickListener(v->vm.prepareDownload(p));b.layoutEdgeDetails.addView(download);}
    }
    @Override public void onSaveInstanceState(@NonNull Bundle state){super.onSaveInstanceState(state);state.putString("exportJson",exportJson);}
    @Override public void onDestroyView(){super.onDestroyView();b=null;}
}
