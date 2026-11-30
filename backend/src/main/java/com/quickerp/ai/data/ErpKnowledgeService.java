package com.quickerp.ai.data;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.quickerp.ai.AiModels.AccessContext;

/** Permission-filtered retrieval from checked-in tenant knowledge documents. */
public final class ErpKnowledgeService {
    private final VerifiedKnowledgeIndex index;
    public ErpKnowledgeService(ObjectMapper mapper) { this.index = new VerifiedKnowledgeIndex(mapper); }
    public ObjectNode search(String text, AccessContext scope) { return index.search("tenant", text, scope); }
}
