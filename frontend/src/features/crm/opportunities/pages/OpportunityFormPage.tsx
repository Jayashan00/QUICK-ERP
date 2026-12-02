import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { OpportunityFormModal } from '../components/OpportunityFormModal';

export function OpportunityFormPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  return (
    <OpportunityFormModal
      isOpen
      opportunityId={id}
      navigateOnSave
      initialValues={{
        name: searchParams.get('opportunityName') ?? '',
        leadId: searchParams.get('leadId') ?? '',
        leadName: searchParams.get('leadName') ?? '',
        expectedValue: Number(searchParams.get('expectedValue') ?? 0),
        ownerId: searchParams.get('ownerId') ?? undefined,
      }}
      onClose={() => navigate(id ? `/crm/opportunities/${id}` : '/crm/opportunities')}
    />
  );
}
