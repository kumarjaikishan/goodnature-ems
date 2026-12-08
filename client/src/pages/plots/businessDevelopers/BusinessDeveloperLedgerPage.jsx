import React, { useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { apiClient } from '../../../utils/apiClient';
import PageLoader from '../../../components/common/PageLoader';

const BusinessDeveloperLedgerPage = () => {
  const { id: paramId } = useParams();
  const user = useSelector((state) => state.user);
  const loggedInId = user?.profile?.id || user?.profile?._id || user?.id || user?._id;
  const targetId = paramId || loggedInId;

  const navigate = useNavigate();

  useEffect(() => {
    if (targetId) {
      // Look up business developer info to forward cleanly to the universal ledger page
      apiClient({ url: `plots/sponsors/${targetId}/ledger` })
        .then((res) => {
          const sp = res.data?.sponsor;
          const isBranchPartner = Boolean(
            sp?.isBranchPartner ||
            sp?.sponsorCode?.startsWith('BRP-') ||
            sp?.sponsorCode?.startsWith('BR-') ||
            res.data?.isBranchPartner
          );
          const isAssociate = !isBranchPartner && (sp?.isDeveloperSponsor === false || Boolean(sp?.parentSponsor) || sp?.sponsorCode?.startsWith('BA-'));
          const computedType = isBranchPartner ? 'branch_partner' : (isAssociate ? 'associate' : 'partner');

          const defaultLabel = isBranchPartner ? 'Branch Partner' : (isAssociate ? 'Business Associate' : 'Business Partner');
          const branchSuffix = (isBranchPartner && sp?.branchName) ? ` (${sp.branchName})` : '';
          const name = encodeURIComponent(`${sp?.name || defaultLabel}${branchSuffix}`);
          const empId = encodeURIComponent(sp?.sponsorCode || sp?.customerId || '');
          const imgParam = sp?.profileImage ? `&profileimage=${encodeURIComponent(sp.profileImage)}` : '';

          const destinationLedgerId = sp?.ledgerId || targetId;
          const mappedEntries = (res.data?.transactions || []).map((tx, idx) => ({
            _id: tx.id || tx._id || `tx-${idx}`,
            date: tx.date,
            particular: tx.particular || tx.description || tx.roleLabel || 'Commission Entry',
            credit: Number(tx.credit || 0),
            debit: Number(tx.debit || 0),
            balance: Number(tx.balance || 0),
            entryType: tx.category === 'COMMISSION_FIXED' || tx.category === 'INCENTIVE' ? 'AUTO_COMMISSION' : tx.type,
          }));

          navigate(`/dashboard/ledger/${destinationLedgerId}?name=${name}&empid=${empId}&ledgertype=${computedType}${imgParam}`, {
            replace: true,
            state: { sponsorEntries: mappedEntries }
          });
        })
        .catch(() => {
          navigate(`/dashboard/ledger/${targetId}?name=Business Developer&ledgertype=associate`, { replace: true });
        });
    }
  }, [targetId, navigate]);

  return (
    <PageLoader
      title="Opening Financial Ledger..."
      subtitle="Redirecting to the official company account ledger"
    />
  );
};

export default BusinessDeveloperLedgerPage;
