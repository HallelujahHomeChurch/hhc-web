import {render,screen} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {annualRequest} from './annualTransport';
import type {Auth} from './annual';
import type {FamilyAccess} from './household';
import {FamilyProgress} from './FamilyProgress';
import {peerClient} from './peer';

vi.mock('./annualTransport',()=>({annualRequest:vi.fn()}));

it('shows adult follow-up without document details or a task action',async()=>{
  const subjectId=crypto.randomUUID();
  const entryId=crypto.randomUUID();
  const peer=peerClient({} as Auth,{eventId:crypto.randomUUID(),eventVersion:crypto.randomUUID()},crypto.randomUUID(),entryId);
  const person={subjectId,name:'Sample',kind:'self',passportStatus:'missing'};
  vi.mocked(annualRequest).mockResolvedValue({person:{...person,passportMissing:['passportPhoto'],canSupplementPhoto:true,passportMode:'event'}});
  expect(await peer.people([{subjectId}],new AbortController().signal)).toEqual([person]);
  const labels=getMessages('zh-Hant').registrations;
  const family={data:{items:[{state:'active',entries:[entryId]}]}} as FamilyAccess;
  const report={total:1,waiting:0,uncertain:false};
  render(<FamilyProgress entry="self" family={family} labels={labels} busy={false}
    reports={{self:report,[entryId]:{...report,ownerFollowUp:true}}}/>);
  expect(screen.getByText(/護照待補，請由本人辦理/)).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
});

it('keeps two named grants on the same order separate in the progress summary',()=>{
  const labels=getMessages('zh-Hant').registrations;
  const family={data:{items:['a','b'].map(scopeId=>({scopeId,state:'active',entries:['same'],dependentOnly:true}))}} as FamilyAccess;
  const report={total:1,waiting:0,uncertain:false};
  render(<FamilyProgress entry="self" family={family} labels={labels} busy={false}
    reports={{self:report,'a/same':report,'b/same':{...report,waiting:1,nextLabel:'第二位待補件'}}}/>);
  expect(screen.getByText('第二位待補件')).toBeVisible();
});
