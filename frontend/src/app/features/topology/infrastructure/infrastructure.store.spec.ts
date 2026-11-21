import {describe,it,expect,beforeEach} from 'vitest';
import {TestBed} from '@angular/core/testing';
import {AuthFacade} from '../../../core/auth/facades/auth.facade';
import {InfrastructureStore,validateInfrastructure,infrastructurePayload} from './infrastructure.store';
const json=JSON.stringify({host:'srv',dirIp:'192.168.1.20',mask:'255.255.255.0',gateway:'192.168.1.1',extra:{ports:[443]}});
describe('Infrastructure front',()=>{
 beforeEach(()=>{localStorage.clear();TestBed.configureTestingModule({providers:[{provide:AuthFacade,useValue:{isDemo:()=>true,currentUser:()=>null}}]});});
 it('preserves properties and builds the export contract',()=>{const value=validateInfrastructure(' Lab ',' Server ','Servidor','REGISTER_INFRA',json);expect(infrastructurePayload(value)).toEqual({idAccion:'REGISTER_INFRA',alias:'Server',config:{...JSON.parse(json),infraestructura:'Lab',tipoNodo:'Servidor'}});});
 it.each(['{broken}','[]','null',json+' trailing',json.replace('192.168.1.20','999.168.1.1'),json.replace('255.255.255.0','255.0.255.0')])('rejects invalid config %s',config=>{expect(()=>validateInfrastructure('Lab','Server','Host','register',config)).toThrow();});
 it('requires metadata',()=>expect(()=>validateInfrastructure('','Server','Host','register',json)).toThrow());
 it('persists, prevents duplicate aliases, groups nodes and deletes',()=>{const store=TestBed.inject(InfrastructureStore);const value=validateInfrastructure('Lab','Server','Servidor','register',json);store.save(value);expect(()=>store.save(value)).toThrow();store.save({...value,alias:'PC',type:'Host'});const merged=store.merge({nodes:[],edges:[]});expect(merged.nodes.filter(n=>n.kind==='SEGMENT')).toHaveLength(1);expect(merged.edges).toHaveLength(2);expect(JSON.parse(localStorage.getItem('netguard_infrastructure_web:demo')!)).toHaveLength(2);store.remove(store.drafts()[0].localId);expect(store.drafts()).toHaveLength(1);});
 it('keeps local metadata after publication without duplicating server graph nodes',()=>{
   const store=TestBed.inject(InfrastructureStore);store.save(validateInfrastructure('Lab','Server','Servidor','register',json));
   const id=store.drafts()[0].localId;store.markPublished(id,'srv','lab');
   expect(store.drafts()[0].serverAssetId).toBe('srv');expect(store.drafts()[0].config['gateway']).toBe('192.168.1.1');
   expect(store.merge({nodes:[],edges:[]}).nodes).toHaveLength(0);
 });

});
