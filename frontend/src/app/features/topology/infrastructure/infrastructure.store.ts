import { computed, inject, Injectable, signal } from '@angular/core';
import { AuthFacade } from '../../../core/auth/facades/auth.facade';
import { LogicalTopology, TopologyNode, TopologyEdge } from '../models/topology.model';
export interface InfrastructureDraft { localId: string; serverAssetId?: string; serverSegmentId?: string; name: string; alias: string; type: 'Servidor' | 'Host'; idAccion: string; config: Record<string, unknown>; }
export function validateInfrastructure(name: string, alias: string, type: string, action: string, json: string): Omit<InfrastructureDraft, 'localId'> {
  if (!name.trim() || !alias.trim() || !action.trim()) throw new Error('Completa el nombre, el alias y la acción.');
  if (name.trim().length > 120 || alias.trim().length > 120 || action.trim().length > 120) throw new Error('Los campos admiten hasta 120 caracteres.');
  if (type !== 'Servidor' && type !== 'Host') throw new Error('Selecciona Servidor o Host.');
  if (json.length > 65536) throw new Error('La configuración supera 64 KB.');
  let config: Record<string, unknown>;
  try { config = JSON.parse(json); } catch { throw new Error('Introduce un JSON válido, con claves entre comillas y sin comas finales.'); }
  if (!config || Array.isArray(config) || typeof config !== 'object') throw new Error('La configuración debe ser un objeto JSON.');
  for (const key of ['host','dirIp','mask','gateway']) if (typeof config[key] !== 'string' || !(config[key] as string).trim()) throw new Error(`La propiedad "${key}" es obligatoria y debe ser texto.`);
  for (const key of ['dirIp','mask','gateway']) if (!/^(?:(?:0|[1-9]\d?|1\d\d|2[0-4]\d|25[0-5])\.){3}(?:0|[1-9]\d?|1\d\d|2[0-4]\d|25[0-5])$/.test(config[key] as string)) throw new Error(`La propiedad "${key}" debe ser IPv4 válida.`);
  const mask = (config['mask'] as string).split('.').reduce((n, part) => (n << 8) | Number(part), 0);
  const inverse = ~mask >>> 0;
  if ((inverse & (inverse + 1)) !== 0) throw new Error('La máscara debe tener bits contiguos, por ejemplo 255.255.255.0.');
  return {name:name.trim(),alias:alias.trim(),type,idAccion:action.trim(),config};
}
export function infrastructurePayload(d: Omit<InfrastructureDraft, 'localId'>) {
  return {idAccion:d.idAccion,alias:d.alias,config:{...d.config,infraestructura:d.name,tipoNodo:d.type}};
}
@Injectable({providedIn:'root'})
export class InfrastructureStore {
  private readonly auth = inject(AuthFacade);
  private readonly revision = signal(0);
  private readonly key = computed(() => 'netguard_infrastructure_web:' + (this.auth.isDemo() ? 'demo' : this.auth.currentUser()?.username ?? 'guest'));
  readonly drafts = computed<InfrastructureDraft[]>(() => {
    this.revision();
    const raw = localStorage.getItem(this.key());
    if (!raw) return [];
    const data: InfrastructureDraft[] = JSON.parse(raw);
    if (!Array.isArray(data)) throw new Error('No se pudieron leer los borradores locales.');
    return data;
  });
  save(value: Omit<InfrastructureDraft,'localId'>): void {
    const entries=this.drafts();
    if (entries.some(d=>d.name.toLocaleLowerCase()===value.name.toLocaleLowerCase() && d.alias.toLocaleLowerCase()===value.alias.toLocaleLowerCase())) throw new Error('Ya existe ese alias dentro de la infraestructura.');
    this.write([...entries,{...value,localId:crypto.randomUUID()}]);
  }
  markPublished(id: string, assetId: string, segmentId: string): void {
    this.write(this.drafts().map(d => d.localId === id ? { ...d, serverAssetId: assetId, serverSegmentId: segmentId } : d));
  }
  remove(id:string): void { this.write(this.drafts().filter(d=>d.localId!==id)); }
  private write(drafts: InfrastructureDraft[]):void {
    try { localStorage.setItem(this.key(),JSON.stringify(drafts)); } catch { throw new Error('El navegador no permitió guardar. Comprueba el espacio y los permisos de almacenamiento.'); }
    this.revision.update(n=>n+1);
  }
  merge(base: LogicalTopology): LogicalTopology {
    const nodes:TopologyNode[]=[...base.nodes]; const edges:TopologyEdge[]=[...base.edges];
    for (const draft of this.drafts()) {
      if (draft.serverAssetId) continue;
      const group='local-infra:'+draft.name.toLocaleLowerCase(); const id='local-host:'+draft.localId;
      if (!nodes.some(n=>n.id===group)) nodes.push({id:group,resourceId:group,kind:'SEGMENT',label:draft.name,type:'Infraestructura local',segmentId:null,status:null});
      nodes.push({id,resourceId:id,kind:'ASSET',label:draft.alias,type:draft.type,segmentId:group,status:null,ip:String(draft.config['dirIp']),logicalSegment:draft.name});
      edges.push({id:'local-member:'+draft.localId,source:group,target:id,relation:'PERTENECE_A'});
    }
    return {nodes,edges};
  }
}
